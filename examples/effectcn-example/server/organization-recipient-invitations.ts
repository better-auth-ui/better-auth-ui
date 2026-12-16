import { APIError } from "better-auth/api"
import { Array, Clock, Effect } from "effect"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const listPath = `${organizationSettingsApiPath}/user-invitations`
const acceptPath = `${listPath}/accept`
const rejectPath = `${listPath}/reject`

export const isOrganizationRecipientInvitationsPath = (path: string) =>
  path === listPath || path.startsWith(`${listPath}/`)

type RecipientInvitation = {
  readonly id: string
  readonly organizationName?: string | undefined
  readonly role: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

type DecisionInput = {
  readonly headers: Headers
  readonly body: { readonly invitationId: string }
}

type DecisionResult = {
  readonly invitation: { readonly id: string; readonly status: string } | null
}

type RecipientMethods = {
  readonly listUserInvitations: (input: {
    readonly headers: Headers
  }) => Promise<readonly RecipientInvitation[]>
  readonly acceptInvitation: (input: DecisionInput) => Promise<DecisionResult>
  readonly rejectInvitation: (input: DecisionInput) => Promise<DecisionResult>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string; readonly emailVerified: boolean }
} | null>

export function hasOrganizationRecipientMethods(
  api: object
): api is RecipientMethods {
  return (
    "listUserInvitations" in api &&
    typeof api.listUserInvitations === "function" &&
    "acceptInvitation" in api &&
    typeof api.acceptInvitation === "function" &&
    "rejectInvitation" in api &&
    typeof api.rejectInvitation === "function"
  )
}

const unavailableInvitation = () =>
  organizationResponse(409, "INVITATION_UNAVAILABLE")

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    switch (cause.body?.code ?? "") {
      case "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION":
      case "EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION": {
        return organizationResponse(403, "EMAIL_NOT_VERIFIED")
      }
      case "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION": {
        return organizationResponse(404, "NOT_FOUND")
      }
      case "INVITATION_NOT_FOUND":
      case "ORGANIZATION_NOT_FOUND":
      case "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED": {
        return unavailableInvitation()
      }
      default: {
        break
      }
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

function invitationOperation(request: Request) {
  const path = new URL(request.url).pathname
  if (request.method === "GET" && path === listPath) {
    return "list"
  }
  if (request.method === "POST" && path === acceptPath) {
    return "accept"
  }
  if (request.method === "POST" && path === rejectPath) {
    return "reject"
  }
  return undefined
}

async function readInvitationId(request: Request) {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json") {
    return undefined
  }

  const body = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in body)) {
    return undefined
  }

  try {
    const input: unknown = JSON.parse(body.text)
    if (
      !input ||
      typeof input !== "object" ||
      Object.keys(input).length !== 1 ||
      !("invitationId" in input) ||
      typeof input.invitationId !== "string" ||
      !/^[\w-]{1,128}$/u.test(input.invitationId)
    ) {
      return undefined
    }
    return input.invitationId
  } catch {
    return undefined
  }
}

function invitationProjection({
  id,
  organizationName,
  role,
  createdAt
}: RecipientInvitation) {
  if (organizationName === undefined) {
    throw new Error("Invitation provider omitted the organization name")
  }
  return { id, organizationName, role, createdAt: createdAt.toISOString() }
}

export function createFixtureOrganizationRecipientInvitations({
  provider,
  readSession
}: {
  readonly provider: RecipientMethods
  readonly readSession: ReadSession
}) {
  const decisionsInFlight = new Set<string>()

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
    const action = invitationOperation(request)
    if (!exact || !sameSite || action === undefined) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!headers.has("Cookie")) {
      return organizationResponse(401, "UNAUTHENTICATED")
    }

    try {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      if (!live.user.emailVerified) {
        return organizationResponse(403, "EMAIL_NOT_VERIFIED")
      }

      if (action === "list") {
        const pending = await provider.listUserInvitations({ headers })
        const now = Effect.runSync(Clock.currentTimeMillis)
        const open = Array.filter(
          pending,
          (row) => row.expiresAt.getTime() > now
        )
        return Response.json(
          { invitations: Array.map(open, invitationProjection) },
          { headers: privateOrganizationHeaders }
        )
      }

      const invitationId = await readInvitationId(request)
      if (invitationId === undefined) {
        return organizationResponse(400, "INVALID_INPUT")
      }
      const pending = await provider.listUserInvitations({ headers })
      const invitation = pending.find((row) => row.id === invitationId)
      if (!invitation) {
        return organizationResponse(404, "NOT_FOUND")
      }
      const now = Effect.runSync(Clock.currentTimeMillis)
      if (
        invitation.expiresAt.getTime() <= now ||
        decisionsInFlight.has(invitationId)
      ) {
        return unavailableInvitation()
      }

      // Unlike acceptance, the installed provider's rejection update is not conditional on pending status.
      decisionsInFlight.add(invitationId)
      try {
        const input = { headers, body: { invitationId } }
        const result =
          action === "accept"
            ? await provider.acceptInvitation(input)
            : await provider.rejectInvitation(input)
        const status = action === "accept" ? "accepted" : "rejected"
        if (
          result.invitation?.id !== invitationId ||
          result.invitation.status !== status
        ) {
          return organizationResponse(503, "UNAVAILABLE")
        }
        return Response.json(
          { action, invitationId },
          { headers: privateOrganizationHeaders }
        )
      } finally {
        decisionsInFlight.delete(invitationId)
      }
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
