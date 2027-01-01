import { APIError } from "better-auth/api"
import { Schema } from "effect"
import {
  type DynamicRoleCreateMethods,
  type DynamicRoleSessionReader,
  scopedDynamicRolePermission
} from "./organization-dynamic-role-create.ts"
import {
  isReservedDynamicRole,
  type prepareOrganizationDynamicRoleDeletion
} from "./organization-dynamic-role-delete.ts"
import type { requireDynamicRoleProvider } from "./organization-dynamic-roles.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const path = `${organizationSettingsApiPath}/dynamic-role-delete-options`
const validId = /^[\w-]{1,128}$/u
export const isOrganizationDynamicRoleDeleteOptionsPath = (pathname: string) =>
  pathname === path || pathname.startsWith(`${path}/`)

const roles = Schema.Array(
  Schema.Struct({
    id: Schema.NonEmptyString,
    organizationId: Schema.NonEmptyString,
    role: Schema.NonEmptyString
  })
)

const notFound = () => organizationResponse(404, "NOT_FOUND")
const denied = () => organizationResponse(403, "FORBIDDEN")
const unavailable = () => organizationResponse(503, "UNAVAILABLE")

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION"
    )
      return notFound()
    if (code === "YOU_ARE_NOT_ALLOWED_TO_LIST_A_ROLE") return denied()
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return unavailable()
}

export function createFixtureOrganizationDynamicRoleDeleteOptions({
  readSession,
  hasPermission,
  listOrgRoles,
  readReferencedRoles,
  serialize
}: {
  readonly readSession: DynamicRoleSessionReader
  readonly hasPermission: DynamicRoleCreateMethods["hasPermission"]
  readonly listOrgRoles: ReturnType<
    typeof requireDynamicRoleProvider
  >["listOrgRoles"]
  readonly readReferencedRoles: ReturnType<
    typeof prepareOrganizationDynamicRoleDeletion
  >["readReferencedRoles"]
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
    const organizationId = pathname.slice(path.length + 1)
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${path}/`) ||
      !validId.test(organizationId)
    )
      return notFound()
    if (!checks.sameSite) return denied()
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const headers = checks.sessionHeaders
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
        if (!(await may("ac", "read")) || !(await may("ac", "delete")))
          return denied()
        // Use the same scoped provider rows as the catalogue, without its public projection.
        const visible = await listOrgRoles({
          headers,
          query: { organizationId }
        })
        if (
          !Schema.is(roles)(visible) ||
          visible.some(
            (row) =>
              row.organizationId !== organizationId || !validId.test(row.id)
          ) ||
          new Set(visible.map(({ id }) => id)).size !== visible.length
        )
          return unavailable()
        if (!(await may("ac", "read")) || !(await may("ac", "delete")))
          return denied()
        const referenced = readReferencedRoles(organizationId)
        const eligibleByRoleId = Object.fromEntries(
          visible.map(({ id, role }) => [
            id,
            !isReservedDynamicRole(role) && !referenced.has(role)
          ])
        )
        return Response.json(
          { organizationId, eligibleByRoleId },
          { headers: privateOrganizationHeaders }
        )
      })
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
