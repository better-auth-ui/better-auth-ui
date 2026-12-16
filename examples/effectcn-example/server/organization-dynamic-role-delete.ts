import { APIError } from "better-auth/api"
import { defaultRoles } from "better-auth/plugins/organization/access"
import { Option, Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import {
  type DynamicRoleCreateMethods,
  type DynamicRoleSessionReader,
  readDynamicRoleBody,
  scopedDynamicRolePermission
} from "./organization-dynamic-role-create.ts"
import type { prepareOrganizationDynamicRoleName } from "./organization-dynamic-role-edit.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const route = `${organizationSettingsApiPath}/dynamic-role-delete`
const validId = /^[\w-]{1,128}$/u
export const isOrganizationDynamicRoleDeletePath = (path: string) =>
  path === route || path.startsWith(`${route}/`)

type Scope = { readonly organizationId: string; readonly roleId: string }
type DeleteOrgRole = (input: {
  readonly headers: Headers
  readonly body: Scope
}) => Promise<unknown>
type DeletionProvider = {
  readonly deleteOrgRole: DeleteOrgRole
  // For synthetic test setup only; the fixture's invitation HTTP contract remains unchanged.
  readonly createInvitation: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly email: string
      readonly role: string[]
    }
  }) => Promise<{ readonly id: string; readonly expiresAt: Date | string }>
}

function hasRoleDeleteMethods(api: object): api is DeletionProvider {
  return (
    "deleteOrgRole" in api &&
    typeof api.deleteOrgRole === "function" &&
    "createInvitation" in api &&
    typeof api.createInvitation === "function"
  )
}

export function requireDynamicRoleDeleteProvider(
  api: object
): DeletionProvider {
  if (!hasRoleDeleteMethods(api))
    throw new Error("Organization dynamic role delete provider is unavailable.")
  return api
}

export function prepareOrganizationDynamicRoleDeletion(database: DatabaseSync) {
  // Stored pending invitations remain references even after expiry. Do not
  // release a reference on expiry alone or rewrite it as part of deletion.
  const references = database.prepare(`
    SELECT role FROM member WHERE organizationId = ?
    UNION ALL
    SELECT role FROM invitation WHERE organizationId = ? AND status = 'pending'
  `)
  const roleRow = database.prepare(
    "SELECT 1 FROM organizationRole WHERE id = ?"
  )
  const readReferencedRoles = (organizationId: string): ReadonlySet<string> => {
    const all = new Set<string>()
    for (const { role: stored } of references.all(
      organizationId,
      organizationId
    )) {
      if (typeof stored !== "string")
        throw new TypeError("Invalid persisted role reference.")
      for (const token of stored.split(",")) all.add(token.trim())
    }
    return all
  }
  return {
    readReferencedRoles,
    hasRoleReferences: (organizationId: string, role: string) =>
      readReferencedRoles(organizationId).has(role),
    isRoleAbsent: (roleId: string) => roleRow.get(roleId) === undefined
  }
}

export const isReservedDynamicRole = (role: string) =>
  Object.hasOwn(defaultRoles, role.trim().toLowerCase())

const receipt = Schema.decodeUnknownOption(
  Schema.Struct({ success: Schema.Literal(true) }),
  { onExcessProperty: "error" }
)
const notFound = () => organizationResponse(404, "NOT_FOUND")
const denied = () => organizationResponse(403, "FORBIDDEN")
const inUse = () => organizationResponse(409, "ROLE_IN_USE")
const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function providerFailure(cause: unknown, attempted: boolean) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "ROLE_NOT_FOUND" ||
      code === "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" ||
      code === "CANNOT_DELETE_A_PRE_DEFINED_ROLE"
    )
      return notFound()
    if (code === "YOU_ARE_NOT_ALLOWED_TO_DELETE_A_ROLE") return denied()
    if (code === "ROLE_IS_ASSIGNED_TO_MEMBERS") return inUse()
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return attempted ? unconfirmed() : organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationDynamicRoleDelete({
  readSession,
  hasPermission,
  readRoleName,
  hasRoleReferences,
  deleteOrgRole,
  isRoleAbsent,
  serialize
}: Pick<
  ReturnType<typeof prepareOrganizationDynamicRoleDeletion>,
  "hasRoleReferences" | "isRoleAbsent"
> & {
  readonly readSession: DynamicRoleSessionReader
  readonly hasPermission: DynamicRoleCreateMethods["hasPermission"]
  readonly readRoleName: ReturnType<typeof prepareOrganizationDynamicRoleName>
  readonly deleteOrgRole: DeleteOrgRole
  readonly serialize: <T>(
    organizationId: string,
    operation: () => Promise<T>
  ) => Promise<T>
}) {
  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const { pathname, search } = new URL(request.url)
    const [organizationId, roleId, extra] = pathname
      .slice(route.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "POST" ||
      !pathname.startsWith(`${route}/`) ||
      !organizationId ||
      !roleId ||
      extra !== undefined ||
      !validId.test(organizationId) ||
      !validId.test(roleId)
    )
      return notFound()
    if (!checks.sameSite) return denied()
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const body = await readDynamicRoleBody(request)
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length > 0
    )
      return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    const scope = { organizationId, roleId }
    const may = scopedDynamicRolePermission(
      hasPermission,
      headers,
      organizationId
    )
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.user.id !== actor.session.userId)
          return organizationResponse(401, "UNAUTHENTICATED")
        if (!(await may("ac", "delete"))) return denied()
        const role = readRoleName(scope)
        if (role === undefined || isReservedDynamicRole(role)) return notFound()
        if (hasRoleReferences(organizationId, role)) return inUse()

        let result: unknown
        try {
          // The provider reauthorizes deletion and checks membership references.
          // This fixture queue does not order every invitation path.
          result = await deleteOrgRole({ headers, body: scope })
        } catch (cause) {
          return providerFailure(cause, true)
        }
        try {
          if (Option.isNone(receipt(result)) || !isRoleAbsent(roleId))
            return unconfirmed()
          return Response.json(
            { ...scope, action: "delete" },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // A provider call may already have deleted the role. Do not replay it.
          return unconfirmed()
        }
      })
    } catch (cause) {
      return providerFailure(cause, false)
    }
  }
}
