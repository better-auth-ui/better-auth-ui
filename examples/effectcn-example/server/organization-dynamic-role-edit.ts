import { APIError } from "better-auth/api"
import { defaultStatements } from "better-auth/plugins/organization/access"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import {
  type DynamicRoleCreateMethods,
  type DynamicRolePermission,
  type DynamicRoleSessionReader,
  dynamicRoleRecord,
  dynamicRoleWriteReceipt,
  parseDynamicRolePermission,
  type prepareOrganizationDynamicRoleConfirmation,
  readDynamicRoleBody,
  sameGrants,
  scopedDynamicRolePermission
} from "./organization-dynamic-role-create.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const route = `${organizationSettingsApiPath}/dynamic-role-edit`
const validId = /^[\w-]{1,128}$/u

export const isOrganizationDynamicRoleEditPath = (path: string) =>
  path === route || path.startsWith(`${route}/`)

type Scope = { readonly organizationId: string; readonly roleId: string }
type EditProvider = {
  readonly getOrgRole: (input: {
    readonly headers: Headers
    readonly query: Scope
  }) => Promise<unknown>
  readonly updateOrgRole: (input: {
    readonly headers: Headers
    readonly body: Scope & {
      readonly data: { readonly permission: DynamicRolePermission }
    }
  }) => Promise<unknown>
}

function hasRoleEditMethods(api: object): api is EditProvider {
  return (
    "getOrgRole" in api &&
    typeof api.getOrgRole === "function" &&
    "updateOrgRole" in api &&
    typeof api.updateOrgRole === "function"
  )
}

export function requireDynamicRoleEditProvider(api: object): EditProvider {
  if (!hasRoleEditMethods(api))
    throw new Error("Organization dynamic role edit provider is unavailable.")
  return api
}

export function prepareOrganizationDynamicRoleName(database: DatabaseSync) {
  const read = database.prepare(
    "SELECT role FROM organizationRole WHERE organizationId = ? AND id = ?"
  )
  return ({ organizationId, roleId }: Scope) => {
    const row = read.get(organizationId, roleId)
    if (!row) return undefined
    const name = row["role"]
    if (typeof name !== "string" || !name)
      throw new TypeError("Invalid persisted dynamic role name.")
    return name
  }
}

async function readPermission(request: Request) {
  const body = await readDynamicRoleBody(request)
  if (
    !body ||
    typeof body !== "object" ||
    Object.keys(body).length !== 1 ||
    !("permission" in body)
  )
    return undefined
  return parseDynamicRolePermission(body.permission)
}

async function readEditablePermissions(
  may: ReturnType<typeof scopedDynamicRolePermission>
) {
  const entries = await Promise.all(
    Object.entries(defaultStatements).map(async ([resource, actions]) => {
      const held = await Promise.all(
        actions.map((action) => may(resource, action))
      )
      return [resource, actions.filter((_, index) => held[index])] as const
    })
  )
  return Object.fromEntries(entries.filter(([, actions]) => actions.length > 0))
}

const denied = () => organizationResponse(403, "FORBIDDEN")
const notFound = () => organizationResponse(404, "NOT_FOUND")
const unavailable = () => organizationResponse(503, "UNAVAILABLE")
const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function providerFailure(cause: unknown, attempted: boolean) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "ROLE_NOT_FOUND" ||
      code === "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION"
    )
      return notFound()
    if (
      code === "YOU_ARE_NOT_ALLOWED_TO_READ_A_ROLE" ||
      code === "YOU_ARE_NOT_ALLOWED_TO_UPDATE_A_ROLE"
    )
      return denied()
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return attempted ? unconfirmed() : unavailable()
}

export function createFixtureOrganizationDynamicRoleEdit({
  readSession,
  hasPermission,
  getOrgRole,
  updateOrgRole,
  readRoleName,
  confirmRole,
  serialize
}: EditProvider & {
  readonly readSession: DynamicRoleSessionReader
  readonly hasPermission: DynamicRoleCreateMethods["hasPermission"]
  readonly readRoleName: ReturnType<typeof prepareOrganizationDynamicRoleName>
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
    const [organizationId, roleId, extra] = pathname
      .slice(route.length + 1)
      .split("/")
    const write = request.method === "POST"
    if (
      !checks.exact ||
      (!write && request.method !== "GET") ||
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
    const permission = write ? await readPermission(request) : undefined
    if (write && permission === undefined)
      return organizationResponse(400, "INVALID_INPUT")

    const scope = { organizationId, roleId }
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
        if (permission === undefined) {
          // getOrgRole checks ac:read before looking up the exact role ID.
          const role = await getOrgRole({ headers, query: scope })
          if (
            !Schema.is(dynamicRoleRecord)(role) ||
            role.organizationId !== organizationId ||
            role.id !== roleId
          )
            return unavailable()
          const grants = parseDynamicRolePermission(role.permission)
          if (!grants) return unavailable()
          const editablePermissions = (await may("ac", "update"))
            ? await readEditablePermissions(may)
            : undefined
          const canUpdate =
            editablePermissions !== undefined && (await may("ac", "update"))
          if (!(await may("ac", "read"))) return denied()
          return Response.json(
            {
              organizationId,
              role: { id: roleId, role: role.role, permission: grants },
              canUpdate,
              ...(canUpdate && { editablePermissions })
            },
            { headers: privateOrganizationHeaders }
          )
        }

        if (!(await may("ac", "update"))) return denied()
        const decisions = await Promise.all(
          Object.entries(permission).flatMap(([resource, actions]) =>
            actions.map((action) => may(resource, action))
          )
        )
        if (decisions.includes(false)) return denied()

        // The write grant does not grant detail access. Read the name internally
        // only to compare it with the subsequent provider and SQLite receipts.
        const role = readRoleName(scope)
        if (role === undefined) return notFound()
        let result: unknown
        try {
          result = await updateOrgRole({
            headers,
            body: { ...scope, data: { permission } }
          })
        } catch (cause) {
          return providerFailure(cause, true)
        }
        try {
          if (!Schema.is(dynamicRoleWriteReceipt)(result)) return unconfirmed()
          const saved = result.roleData
          if (
            saved.organizationId !== organizationId ||
            saved.id !== roleId ||
            saved.role !== role ||
            !sameGrants(saved.permission, permission) ||
            !confirmRole(saved)
          )
            return unconfirmed()
          return Response.json(
            { ...scope, action: "update" },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // The write may have persisted. Do not retry or roll back here.
          return unconfirmed()
        }
      })
    } catch (cause) {
      return providerFailure(cause, false)
    }
  }
}
