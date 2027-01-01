import { APIError } from "better-auth/api"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const peoplePrefix = `${organizationSettingsApiPath}/people/`
const cancelSuffix = "/cancel-invitation"
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationCancelInvitationPath = (path: string) =>
  path.startsWith(peoplePrefix) && path.endsWith(cancelSuffix)

type ProviderInvitation = {
  readonly id: string
  readonly organizationId: string
  readonly status: string
}

type CancelMethods = {
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: { readonly invitation: ["cancel"] }
    }
  }) => Promise<{ readonly success: unknown }>
  readonly listInvitations: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<readonly ProviderInvitation[]>
  readonly cancelInvitation: (input: {
    readonly headers: Headers
    readonly body: { readonly invitationId: string }
  }) => Promise<ProviderInvitation | null>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function hasOrganizationCancelInvitationMethods(
  api: object
): api is CancelMethods {
  return (
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "listInvitations" in api &&
    typeof api.listInvitations === "function" &&
    "cancelInvitation" in api &&
    typeof api.cancelInvitation === "function"
  )
}

export function createInvitationDecisionQueue() {
  const tails = new Map<string, Promise<void>>()
  // The fixture's provider guards acceptance atomically, but cancel and reject
  // update by ID alone. Serialize these decisions per invitation in this server.
  return async <T>(id: string, decide: () => Promise<T>): Promise<T> => {
    const current = (tails.get(id) ?? Promise.resolve()).then(decide)
    const tail = current.then(
      () => undefined,
      () => undefined
    )
    tails.set(id, tail)
    try {
      return await current
    } finally {
      if (tails.get(id) === tail) tails.delete(id)
    }
  }
}

async function readInvitationId(request: Request) {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json") return undefined

  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return undefined

  try {
    const body: unknown = JSON.parse(result.text)
    if (
      !body ||
      typeof body !== "object" ||
      Object.keys(body).length !== 1 ||
      !("invitationId" in body) ||
      typeof body.invitationId !== "string" ||
      !validId(body.invitationId)
    ) {
      return undefined
    }
    return body.invitationId
  } catch {
    return undefined
  }
}

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    switch (cause.body?.code ?? "") {
      case "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION":
      case "MEMBER_NOT_FOUND":
      case "ORGANIZATION_NOT_FOUND":
      case "INVITATION_NOT_FOUND": {
        return organizationResponse(404, "NOT_FOUND")
      }
    }
    if (cause.status === "FORBIDDEN") {
      return organizationResponse(403, "FORBIDDEN")
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationCancelInvitation({
  provider,
  readSession,
  decideInvitation
}: {
  readonly provider: CancelMethods
  readonly readSession: ReadSession
  readonly decideInvitation: ReturnType<typeof createInvitationDecisionQueue>
}) {
  return async (
    request: Request,
    {
      exact,
      sameSite,
      sessionHeaders: headers
    }: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const path = new URL(request.url).pathname
    const { method } = request
    const organizationId = path.slice(peoplePrefix.length, -cancelSuffix.length)
    if (
      !exact ||
      !isOrganizationCancelInvitationPath(path) ||
      !validId(organizationId) ||
      (method !== "GET" && method !== "POST")
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!sameSite) return organizationResponse(403, "FORBIDDEN")
    if (!headers.has("Cookie")) {
      return organizationResponse(401, "UNAUTHENTICATED")
    }

    const canCancel = async () =>
      (
        await provider.hasPermission({
          headers,
          body: { organizationId, permissions: { invitation: ["cancel"] } }
        })
      ).success === true

    try {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      if (method === "GET") {
        return Response.json(
          { organizationId, canCancel: await canCancel() },
          { headers: privateOrganizationHeaders }
        )
      }

      const invitationId = await readInvitationId(request)
      if (invitationId === undefined) {
        return organizationResponse(400, "INVALID_INPUT")
      }
      return await decideInvitation(invitationId, async () => {
        if (!(await canCancel())) {
          return organizationResponse(403, "FORBIDDEN")
        }
        // The provider mutation takes only an invitation ID, so bind it to the
        // opened organization before dispatch. The provider rechecks permission.
        const invitations = await provider.listInvitations({
          headers,
          query: { organizationId }
        })
        const invitation = invitations.find(
          (row) =>
            row.id === invitationId && row.organizationId === organizationId
        )
        if (invitation === undefined) {
          return organizationResponse(404, "NOT_FOUND")
        }
        if (invitation.status !== "pending") {
          return organizationResponse(409, "INVITATION_UNAVAILABLE")
        }
        const canceled = await provider.cancelInvitation({
          headers,
          body: { invitationId }
        })
        if (
          canceled?.id !== invitationId ||
          canceled.organizationId !== organizationId ||
          canceled.status !== "canceled"
        ) {
          return organizationResponse(503, "UNAVAILABLE")
        }
        return Response.json(
          { action: "cancel", organizationId, invitationId },
          { headers: privateOrganizationHeaders }
        )
      })
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
