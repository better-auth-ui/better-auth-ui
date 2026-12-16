import { APIError } from "better-auth/api"
import { Schema } from "effect"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const cataloguePath = `${organizationSettingsApiPath}/dynamic-roles`

export const isOrganizationDynamicRolesPath = (path: string) =>
  path === cataloguePath || path.startsWith(`${cataloguePath}/`)

type DynamicRoleProvider = {
  readonly listOrgRoles: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<unknown>
  readonly createOrgRole: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly role: string
      readonly permission: Record<string, string[]>
    }
  }) => Promise<{ readonly roleData: { readonly id: string } }>
}

function hasDynamicRoleMethods(api: object): api is DynamicRoleProvider {
  return (
    "listOrgRoles" in api &&
    typeof api.listOrgRoles === "function" &&
    "createOrgRole" in api &&
    typeof api.createOrgRole === "function"
  )
}

export function requireDynamicRoleProvider(api: object): DynamicRoleProvider {
  if (!hasDynamicRoleMethods(api)) {
    throw new Error("Organization dynamic role provider is unavailable.")
  }
  return api
}

const providerCatalogue = Schema.Array(
  Schema.Struct({
    id: Schema.NonEmptyString,
    organizationId: Schema.NonEmptyString,
    role: Schema.NonEmptyString,
    permission: Schema.Record(Schema.String, Schema.Array(Schema.String))
  })
)

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (code === "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION") {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (code === "YOU_ARE_NOT_ALLOWED_TO_LIST_A_ROLE") {
      return organizationResponse(403, "FORBIDDEN")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function createFixtureOrganizationDynamicRoles({
  readSession,
  listOrgRoles
}: {
  readonly readSession: ReadSession
  readonly listOrgRoles: DynamicRoleProvider["listOrgRoles"]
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
    const organizationId = pathname.slice(cataloguePath.length + 1)
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${cataloguePath}/`) ||
      !/^[\w-]{1,128}$/u.test(organizationId)
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) {
      return organizationResponse(403, "FORBIDDEN")
    }
    if (search) {
      return organizationResponse(400, "INVALID_INPUT")
    }
    try {
      const headers = checks.sessionHeaders
      const actor = await readSession(headers)
      if (!actor || actor.session.userId !== actor.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      // The provider checks current membership and ac:read against this explicit organization.
      const records = await listOrgRoles({ headers, query: { organizationId } })
      if (
        !Schema.is(providerCatalogue)(records) ||
        records.some((record) => record.organizationId !== organizationId)
      ) {
        return organizationResponse(503, "UNAVAILABLE")
      }
      const roles = records.map(({ id, role, permission }) => ({
        id,
        role,
        permissionCount: Object.values(permission).reduce(
          (count, actions) => count + actions.length,
          0
        )
      }))
      return Response.json(
        { organizationId, roles },
        { headers: privateOrganizationHeaders }
      )
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
