import { APIError } from "better-auth/api"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const peoplePrefix = `${organizationSettingsApiPath}/people/`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationMemberRemovalPath = (path: string) =>
  path.startsWith(peoplePrefix) &&
  path.slice(peoplePrefix.length).split("/")[1] === "remove-member"

type Member = {
  readonly id: string
  readonly organizationId: string
  readonly userId: string
  readonly role: string
}

type Scope = { readonly headers: Headers; readonly organizationId: string }

type MemberRemovalMethods = {
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: { readonly member: ["delete"] }
    }
  }) => Promise<{ readonly success: unknown }>
  readonly getActiveMemberRole: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<{ readonly role: string }>
  readonly listMembers: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string } & (
      | {
          readonly limit: 1
          readonly filterField: "id"
          readonly filterOperator: "eq"
          readonly filterValue: string
        }
      | { readonly limit?: never }
    )
  }) => Promise<{ readonly members: readonly Member[]; readonly total: number }>
  readonly removeMember: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly memberIdOrEmail: string
    }
  }) => Promise<{ readonly member: Member | null } | null>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

type SerializeMembershipWrite = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

export function hasOrganizationMemberRemovalMethods(
  api: object
): api is MemberRemovalMethods {
  return (
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "getActiveMemberRole" in api &&
    typeof api.getActiveMemberRole === "function" &&
    "listMembers" in api &&
    typeof api.listMembers === "function" &&
    "removeMember" in api &&
    typeof api.removeMember === "function"
  )
}

async function hasEmptyJsonBody(request: Request) {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json") return false
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return false
  try {
    const body: unknown = JSON.parse(result.text)
    return (
      body !== null &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.keys(body).length === 0
    )
  } catch {
    return false
  }
}

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    switch (cause.body?.code ?? "") {
      case "MEMBER_NOT_FOUND":
      case "ORGANIZATION_NOT_FOUND":
      case "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION":
      case "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION": {
        return organizationResponse(404, "NOT_FOUND")
      }
      case "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER": {
        return organizationResponse(403, "FORBIDDEN")
      }
      case "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER": {
        return organizationResponse(403, "LAST_OWNER")
      }
    }
    if (cause.status === "FORBIDDEN")
      return organizationResponse(403, "FORBIDDEN")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return organizationResponse(503, "UNAVAILABLE")
}

async function readScopedMember(
  provider: MemberRemovalMethods,
  { headers, organizationId }: Scope,
  memberId: string
) {
  const { members, total } = await provider.listMembers({
    headers,
    query: {
      organizationId,
      limit: 1,
      filterField: "id",
      filterOperator: "eq",
      filterValue: memberId
    }
  })
  if (total === 0 && members.length === 0) return undefined
  const [target] = members
  if (
    total !== 1 ||
    members.length !== 1 ||
    target?.id !== memberId ||
    target.organizationId !== organizationId
  ) {
    throw new Error(
      "The organization provider returned an invalid member scope."
    )
  }
  return target
}

const isOwner = ({ role }: Member) => role.split(",").includes("owner")

async function hasAnotherProviderVisibleOwner(
  provider: MemberRemovalMethods,
  { headers, organizationId }: Scope,
  target: Member
) {
  // Use the same bounded, default member window the provider checks on removal.
  const { members } = await provider.listMembers({
    headers,
    query: { organizationId }
  })
  if (members.some((member) => member.organizationId !== organizationId)) {
    throw new Error(
      "The organization provider returned owners outside the scope."
    )
  }
  return (
    members.some(
      (member) =>
        member.id !== target.id &&
        member.userId !== target.userId &&
        isOwner(member)
    ) && members.filter((member) => isOwner(member)).length > 1
  )
}

export function createFixtureOrganizationMemberRemoval({
  provider,
  readSession,
  serializeMembershipWrite
}: {
  readonly provider: MemberRemovalMethods
  readonly readSession: ReadSession
  readonly serializeMembershipWrite: SerializeMembershipWrite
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
    const [organizationId, , memberId, extra] = path
      .slice(peoplePrefix.length)
      .split("/")
    const { method } = request
    if (
      !exact ||
      !isOrganizationMemberRemovalPath(path) ||
      organizationId === undefined ||
      !validId(organizationId) ||
      memberId === undefined ||
      !validId(memberId) ||
      extra !== undefined ||
      (method !== "GET" && method !== "POST")
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!sameSite) return organizationResponse(403, "FORBIDDEN")
    if (!headers.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")

    const handle = async () => {
      const session = await readSession(headers)
      if (!session || session.session.userId !== session.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      const { success } = await provider.hasPermission({
        headers,
        body: { organizationId, permissions: { member: ["delete"] } }
      })
      if (success !== true) return organizationResponse(403, "FORBIDDEN")
      const scope = { headers, organizationId }
      const target = await readScopedMember(provider, scope, memberId)
      if (target === undefined) return organizationResponse(404, "NOT_FOUND")
      const capability = (canRemove: boolean) =>
        Response.json(
          { organizationId, memberId, canRemove },
          { headers: privateOrganizationHeaders }
        )
      if (target.userId === session.user.id) {
        return method === "GET"
          ? capability(false)
          : organizationResponse(403, "USE_LEAVE")
      }
      if (isOwner(target)) {
        const actor = await provider.getActiveMemberRole({
          headers,
          query: { organizationId }
        })
        if (
          !actor.role
            .split(",")
            .map((role) => role.trim())
            .includes("owner")
        ) {
          return organizationResponse(403, "FORBIDDEN")
        }
        if (!(await hasAnotherProviderVisibleOwner(provider, scope, target))) {
          return method === "GET"
            ? capability(false)
            : organizationResponse(403, "LAST_OWNER")
        }
      }
      if (method === "GET") return capability(true)

      const result = await provider.removeMember({
        headers,
        body: { organizationId, memberIdOrEmail: memberId }
      })
      const removed = result?.member
      if (
        removed?.id !== memberId ||
        removed.organizationId !== organizationId ||
        removed.userId !== target.userId ||
        removed.role !== target.role
      ) {
        return organizationResponse(503, "UNAVAILABLE")
      }
      // The provider returns the pre-delete member, not an affected-row count.
      try {
        if ((await readScopedMember(provider, scope, memberId)) !== undefined) {
          return organizationResponse(503, "UNAVAILABLE")
        }
      } catch {
        return organizationResponse(503, "UNAVAILABLE")
      }
      return Response.json(
        { organizationId, memberId, action: "remove" },
        { headers: privateOrganizationHeaders }
      )
    }

    try {
      if (method === "GET") return await handle()
      if (!(await hasEmptyJsonBody(request)))
        return organizationResponse(400, "INVALID_INPUT")
      return await serializeMembershipWrite(organizationId, handle)
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
