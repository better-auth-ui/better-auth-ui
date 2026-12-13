import { APIError } from "better-auth/api"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  assignableStaticInvitationRoles,
  isStaticInvitationRoleList,
  type StaticInvitationRole
} from "./organization-invitation-roles.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const peoplePrefix = `${organizationSettingsApiPath}/people/`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationMemberRoleUpdatePath = (path: string) =>
  path.startsWith(peoplePrefix) &&
  path.slice(peoplePrefix.length).split("/")[1] === "member-roles"

type Member = {
  readonly id: string
  readonly userId: string
  readonly organizationId: string
  readonly role: string
}

type Scope = { readonly headers: Headers; readonly organizationId: string }
type ScopedMemberQuery = {
  readonly organizationId: string
  readonly limit: number
} & (
  | {
      readonly filterField: "id"
      readonly filterOperator: "eq"
      readonly filterValue: string
    }
  | {
      readonly filterField: "role"
      readonly filterOperator: "contains"
      readonly filterValue: "owner"
      readonly offset: number
      readonly sortBy: "id"
      readonly sortDirection: "asc"
    }
)

type RoleUpdateMethods = {
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: { readonly member: ["update"] }
    }
  }) => Promise<{ readonly success: unknown }>
  readonly getActiveMemberRole: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<{ readonly role: string }>
  readonly listMembers: (input: {
    readonly headers: Headers
    readonly query: ScopedMemberQuery
  }) => Promise<{ readonly members: readonly Member[]; readonly total: number }>
  readonly updateMemberRole: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly memberId: string
      readonly role: StaticInvitationRole[]
    }
  }) => Promise<Member | null>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

type SerializeMembershipWrite = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

export function hasOrganizationMemberRoleUpdateMethods(
  api: object
): api is RoleUpdateMethods {
  return (
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "getActiveMemberRole" in api &&
    typeof api.getActiveMemberRole === "function" &&
    "listMembers" in api &&
    typeof api.listMembers === "function" &&
    "updateMemberRole" in api &&
    typeof api.updateMemberRole === "function"
  )
}

async function readRoles(request: Request, allowMultipleRoles: boolean) {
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
      typeof body !== "object" ||
      body === null ||
      Object.keys(body).length !== 1 ||
      !("roles" in body) ||
      !isStaticInvitationRoleList(body.roles) ||
      (!allowMultipleRoles && body.roles.length !== 1)
    ) {
      return undefined
    }
    return body.roles
  } catch {
    return undefined
  }
}

const lastOwner = () => organizationResponse(403, "LAST_OWNER")

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    switch (cause.body?.code ?? "") {
      case "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION":
      case "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION":
      case "ORGANIZATION_NOT_FOUND":
      case "MEMBER_NOT_FOUND": {
        return organizationResponse(404, "NOT_FOUND")
      }
      case "YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER": {
        return lastOwner()
      }
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
    if (cause.status === "FORBIDDEN") {
      return organizationResponse(403, "FORBIDDEN")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

async function readScopedMember(
  provider: RoleUpdateMethods,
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
  const [member] = members
  if (
    total !== 1 ||
    members.length !== 1 ||
    member?.id !== memberId ||
    member.organizationId !== organizationId
  ) {
    throw new Error(
      "The organization provider returned an invalid member scope."
    )
  }
  return member
}

async function hasAnotherStaticOwner(
  provider: RoleUpdateMethods,
  { headers, organizationId }: Scope,
  target: Member
) {
  let offset = 0
  for (;;) {
    const { members, total } = await provider.listMembers({
      headers,
      query: {
        organizationId,
        limit: 25,
        offset,
        sortBy: "id",
        sortDirection: "asc",
        filterField: "role",
        filterOperator: "contains",
        filterValue: "owner"
      }
    })
    if (members.some((member) => member.organizationId !== organizationId)) {
      throw new Error(
        "The organization provider returned owners outside the scope."
      )
    }
    if (
      members.some((member) => {
        const roles = member.role.split(",")
        return (
          member.id !== target.id &&
          member.userId !== target.userId &&
          isStaticInvitationRoleList(roles) &&
          roles.includes("owner")
        )
      })
    ) {
      return true
    }
    offset += members.length
    if (offset >= total) return false
    if (members.length === 0) {
      throw new Error(
        "The organization provider returned an incomplete owner list."
      )
    }
  }
}

export function createFixtureOrganizationMemberRoleUpdate({
  provider,
  readSession,
  serializeMembershipWrite,
  allowMultipleRoles
}: {
  readonly provider: RoleUpdateMethods
  readonly readSession: ReadSession
  readonly serializeMembershipWrite: SerializeMembershipWrite
  readonly allowMultipleRoles: boolean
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
      !isOrganizationMemberRoleUpdatePath(path) ||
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

    const manage = async (roles?: StaticInvitationRole[]) => {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      const { success } = await provider.hasPermission({
        headers,
        body: { organizationId, permissions: { member: ["update"] } }
      })
      if (success !== true) return organizationResponse(403, "FORBIDDEN")

      const { role: actorRole } = await provider.getActiveMemberRole({
        headers,
        query: { organizationId }
      })
      // With the fixture's static role catalog the same creator-role ceiling
      // applies to inviting and editing, but permission is checked separately.
      const assignableRoles = assignableStaticInvitationRoles(actorRole, true)
      if (
        assignableRoles.length === 0 ||
        roles?.some((role) => !assignableRoles.includes(role))
      ) {
        return organizationResponse(403, "FORBIDDEN")
      }
      const scope = { organizationId, headers }
      const member = await readScopedMember(provider, scope, memberId)
      if (member === undefined) return organizationResponse(404, "NOT_FOUND")
      const currentRoles = member.role.split(",")
      if (!isStaticInvitationRoleList(currentRoles)) {
        return organizationResponse(403, "FORBIDDEN")
      }
      const targetIsOwner = currentRoles.includes("owner")
      if (targetIsOwner && !assignableRoles.includes("owner")) {
        return organizationResponse(403, "FORBIDDEN")
      }
      // Better Auth checks the sole-owner rule on self-demotion. Keep that
      // protection for all edits and serialize with the fixture's leave path.
      const ownerRequired =
        targetIsOwner &&
        !roles?.includes("owner") &&
        !(await hasAnotherStaticOwner(provider, scope, member))
      if (roles === undefined) {
        return Response.json(
          {
            organizationId,
            memberId,
            roles: currentRoles,
            assignableRoles,
            ownerRequired,
            allowMultipleRoles
          },
          { headers: privateOrganizationHeaders }
        )
      }
      if (ownerRequired) return lastOwner()

      const expectedRole = roles.join(",")
      const updated = await provider.updateMemberRole({
        headers,
        body: { organizationId, memberId, role: [...roles] }
      })
      if (
        updated?.id !== memberId ||
        updated.organizationId !== organizationId ||
        updated.userId !== member.userId ||
        updated.role !== expectedRole
      ) {
        return organizationResponse(503, "UNAVAILABLE")
      }
      return Response.json(
        { organizationId, memberId, roles },
        { headers: privateOrganizationHeaders }
      )
    }

    try {
      if (method === "GET") return await manage()
      const roles = await readRoles(request, allowMultipleRoles)
      if (roles === undefined) return organizationResponse(400, "INVALID_INPUT")
      return await serializeMembershipWrite(organizationId, () => manage(roles))
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
