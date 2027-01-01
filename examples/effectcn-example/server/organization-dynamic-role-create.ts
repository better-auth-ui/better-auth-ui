import { APIError } from "better-auth/api"
import { defaultStatements } from "better-auth/plugins/organization/access"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const route = `${organizationSettingsApiPath}/dynamic-role-create`
const validId = /^[\w-]{1,128}$/u
const validRole = /^[a-z0-9][a-z0-9 _-]{0,63}$/u

export const isOrganizationDynamicRoleCreatePath = (path: string) =>
  path === route || path.startsWith(`${route}/`)

const permissionSchema = Schema.Record(
  Schema.String,
  Schema.Array(Schema.String)
)
export const dynamicRoleRecord = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  id: Schema.NonEmptyString,
  role: Schema.NonEmptyString,
  permission: permissionSchema
})
export const dynamicRoleWriteReceipt = Schema.Struct({
  success: Schema.Literal(true),
  roleData: dynamicRoleRecord
})
export type DynamicRolePermission = Record<string, string[]>
type RoleRecord = typeof dynamicRoleRecord.Type
const statements: Readonly<Record<string, readonly string[]>> =
  defaultStatements

export type DynamicRoleCreateMethods = {
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: DynamicRolePermission
    }
  }) => Promise<{ readonly success: unknown }>
  // Kept in-process for synthetic role fixtures; there is no HTTP assignment endpoint here.
  readonly updateMemberRole: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly memberId: string
      readonly role: string
    }
  }) => Promise<unknown>
}

type CreateOrgRole = (input: {
  readonly headers: Headers
  readonly body: {
    readonly organizationId: string
    readonly role: string
    readonly permission: DynamicRolePermission
  }
}) => Promise<unknown>

export type DynamicRoleSessionReader = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

function hasDynamicRoleCreateMethods(
  api: object
): api is DynamicRoleCreateMethods {
  return (
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "updateMemberRole" in api &&
    typeof api.updateMemberRole === "function"
  )
}

export function requireDynamicRoleCreateMethods(
  api: object
): DynamicRoleCreateMethods {
  if (!hasDynamicRoleCreateMethods(api)) {
    throw new Error(
      "Organization dynamic role creation provider is unavailable."
    )
  }
  return api
}

export function sameGrants(
  actual: typeof permissionSchema.Type,
  expected: typeof permissionSchema.Type
) {
  const entries = Object.entries(expected)
  return (
    Object.keys(actual).length === entries.length &&
    entries.every(([resource, actions]) => {
      const found = Object.hasOwn(actual, resource)
        ? actual[resource]
        : undefined
      return (
        found !== undefined &&
        found.length === actions.length &&
        actions.every((action) => found.includes(action))
      )
    })
  )
}

export function prepareOrganizationDynamicRoleConfirmation(
  database: DatabaseSync
) {
  const read = database.prepare(`
    SELECT permission FROM organizationRole WHERE organizationId = ? AND id = ? AND role = ?
  `)
  return ({ organizationId, id, role, permission }: RoleRecord) => {
    const stored = read.get(organizationId, id, role)?.["permission"]
    if (typeof stored !== "string") return false
    const decoded: unknown = JSON.parse(stored)
    return (
      Schema.is(permissionSchema)(decoded) && sameGrants(decoded, permission)
    )
  }
}

export async function readDynamicRoleBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]
  if (contentType?.trim().toLowerCase() !== "application/json") return undefined
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return undefined
  try {
    return JSON.parse(result.text)
  } catch {
    return undefined
  }
}

export function parseDynamicRolePermission(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return undefined
  const permission: DynamicRolePermission = {}
  for (const [resource, actions] of Object.entries(input) as [
    string,
    unknown
  ][]) {
    const available = Object.hasOwn(statements, resource)
      ? statements[resource]
      : undefined
    if (
      !available ||
      !Array.isArray(actions) ||
      !actions.every(
        (action): action is string =>
          typeof action === "string" && available.includes(action)
      ) ||
      new Set(actions).size !== actions.length
    )
      return undefined
    permission[resource] = actions
  }
  return permission
}

async function readRole(request: Request) {
  const body = await readDynamicRoleBody(request)
  if (
    !body ||
    typeof body !== "object" ||
    Object.keys(body).length !== 2 ||
    !("role" in body) ||
    typeof body.role !== "string" ||
    !("permission" in body)
  )
    return undefined
  const role = body.role.trim().toLowerCase()
  if (!validRole.test(role) || Object.hasOwn(Object.prototype, role))
    return undefined
  const permission = parseDynamicRolePermission(body.permission)
  return permission && { role, permission }
}

export function scopedDynamicRolePermission(
  hasPermission: DynamicRoleCreateMethods["hasPermission"],
  headers: Headers,
  organizationId: string
) {
  return async (resource: string, action: string) => {
    const { success } = await hasPermission({
      headers,
      body: { organizationId, permissions: { [resource]: [action] } }
    })
    if (typeof success !== "boolean")
      throw new TypeError("Invalid role permission result.")
    return success
  }
}

const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")
function providerFailure(cause: unknown, attempted: boolean) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION"
    )
      return organizationResponse(404, "NOT_FOUND")
    if (code === "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_ROLE")
      return organizationResponse(403, "FORBIDDEN")
    if (code === "ROLE_NAME_IS_ALREADY_TAKEN")
      return organizationResponse(409, "ROLE_NAME_TAKEN")
    if (code === "TOO_MANY_ROLES")
      return organizationResponse(409, "ROLE_LIMIT_REACHED")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return attempted ? unconfirmed() : organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationDynamicRoleCreate({
  readSession,
  hasPermission,
  createOrgRole,
  confirmRole,
  serialize
}: {
  readonly readSession: DynamicRoleSessionReader
  readonly hasPermission: DynamicRoleCreateMethods["hasPermission"]
  readonly createOrgRole: CreateOrgRole
  readonly confirmRole: ReturnType<
    typeof prepareOrganizationDynamicRoleConfirmation
  >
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
    const organizationId = pathname.slice(route.length + 1)
    const isWrite = request.method === "POST"
    if (
      !checks.exact ||
      (!isWrite && request.method !== "GET") ||
      !pathname.startsWith(`${route}/`) ||
      !validId.test(organizationId)
    )
      return organizationResponse(404, "NOT_FOUND")
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const role = isWrite ? await readRole(request) : undefined
    if (isWrite && !role) return organizationResponse(400, "INVALID_INPUT")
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
        if (!(await may("ac", "create")))
          return organizationResponse(403, "FORBIDDEN")

        // Check each action independently, matching the provider's delegation semantics.
        const grants = Object.entries(role?.permission ?? statements)
        const allowed = await Promise.all(
          grants.map(async ([resource, actions]) => {
            const decisions = await Promise.all(
              actions.map((action) => may(resource, action))
            )
            return [
              resource,
              actions.filter((_, index) => decisions[index])
            ] as const
          })
        )
        if (!role)
          return Response.json(
            {
              organizationId,
              permissions: Object.fromEntries(
                allowed.filter(([, actions]) => actions.length > 0)
              )
            },
            { headers: privateOrganizationHeaders }
          )
        if (
          grants.some(
            ([, actions], index) =>
              actions.length !== allowed[index]?.[1].length
          )
        )
          return organizationResponse(403, "FORBIDDEN")

        let result: unknown
        try {
          result = await createOrgRole({
            headers,
            body: { organizationId, ...role }
          })
        } catch (cause) {
          return providerFailure(cause, true)
        }
        try {
          if (!Schema.is(dynamicRoleWriteReceipt)(result)) return unconfirmed()
          const saved = result.roleData
          if (
            !validId.test(saved.id) ||
            saved.organizationId !== organizationId ||
            saved.role !== role.role ||
            !sameGrants(saved.permission, role.permission) ||
            !confirmRole(saved)
          )
            return unconfirmed()
          return Response.json(
            {
              organizationId,
              role: {
                id: saved.id,
                role: saved.role,
                permissionCount: Object.values(role.permission).reduce(
                  (count, actions) => count + actions.length,
                  0
                )
              }
            },
            { status: 201, headers: privateOrganizationHeaders }
          )
        } catch {
          // Provider may have persisted the role. Never retry or roll back here.
          return unconfirmed()
        }
      })
    } catch (cause) {
      return providerFailure(cause, false)
    }
  }
}
