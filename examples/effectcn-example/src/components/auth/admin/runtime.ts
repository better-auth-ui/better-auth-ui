import {
  fieldsWithModelValues,
  getAdditionalFieldDefaultValues,
  getClampedTablePageIndex,
  type AdditionalField
} from "@better-auth-ui/core"
import {
  type adminPlugin,
  isAdminTarget,
  type AdminAuthClient,
  type AdminUser,
  type AdminListUsersParams
} from "@better-auth-ui/core/plugins/admin"
import { Array, Redacted, Schema } from "effect"
import { UiSchema, type Component } from "effect/ui"

export const Table = Schema.Struct({
  search: Schema.String,
  field: Schema.Literals(["email", "name"]),
  operator: Schema.Literals(["contains", "starts_with", "ends_with"]),
  status: Schema.Literals(["all", "active", "banned"]),
  sort: Schema.Literals(["name", "createdAt"]),
  direction: Schema.Literals(["asc", "desc"])
})
export const initialTable: typeof Table.Type = {
  search: "",
  field: "email",
  operator: "contains",
  status: "all",
  sort: "createdAt",
  direction: "desc"
}
const Row = Schema.Struct({
  image: Schema.optionalKey(Schema.String),
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  emailVerified: Schema.Boolean,
  role: Schema.String,
  banned: Schema.Boolean,
  banReason: Schema.String,
  banExpires: Schema.String,
  created: Schema.String
})
export const Page = UiSchema.TaggedEnum({
  Loading: {},
  Denied: { canCreate: Schema.Boolean, canSetRole: Schema.Boolean },
  Failed: {},
  Ready: {
    canSetRole: Schema.Boolean,
    users: Schema.Redacted(Schema.Array(Row)),
    page: Schema.Int,
    total: Schema.Int,
    canCreate: Schema.Boolean,
    canGet: Schema.Boolean
  }
})
const Session = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  created: Schema.String,
  expires: Schema.String,
  ip: Schema.String
})
export const Access = Schema.Struct({
  update: Schema.Boolean,
  email: Schema.Boolean,
  role: Schema.Boolean,
  password: Schema.Boolean,
  ban: Schema.Boolean,
  remove: Schema.Boolean,
  impersonate: Schema.Boolean,
  sessions: Schema.Boolean,
  revoke: Schema.Boolean
})
const Detail = Schema.Struct({
  additional: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  user: Row,
  sessions: Schema.Array(Session),
  access: Access
})
export const Inspector = UiSchema.TaggedEnum({
  Closed: {},
  Loading: {},
  Denied: {},
  Failed: {},
  Ready: { detail: Schema.Redacted(Detail) }
})
type Tab<Props> = {
  readonly id: string
  readonly label: string
  readonly component: Component.Mountable<Props, never>
}
export type Config = ReturnType<typeof adminPlugin> & {
  readonly additionalFields?: readonly AdditionalField[]
  readonly plugins?: readonly {
    readonly id: string
    readonly adminTabs?: readonly (Tab<Record<string, never>> & {
      readonly path: string
    })[]
    readonly adminUserTabs?: readonly Tab<{ readonly userId: string }>[]
  }[]
}
// Additional fields cannot override the model identifiers or independently permissioned core fields.
const reserved = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  "id",
  "name",
  "email",
  "emailVerified",
  "image",
  "role",
  "banned",
  "banReason",
  "banExpires",
  "createdAt",
  "updatedAt",
  "password",
  "session",
  "sessionToken",
  "token",
  "__proto__",
  "constructor",
  "prototype"
])
export const adminFields = (config: Config) =>
  (config.additionalFields ?? []).filter((field) => !reserved.has(field.name))
export function fieldDefaults(config: Config, user: object = {}) {
  const values = getAdditionalFieldDefaultValues(
    fieldsWithModelValues(adminFields(config), { ...user })
  )
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : String(value ?? "")
    ])
  )
}
export const inspectorTabs = (config: Config) =>
  (config.plugins ?? []).flatMap((plugin) =>
    (plugin.adminUserTabs ?? []).map((tab) => ({
      key: `${plugin.id}:${tab.id}`,
      tab
    }))
  )
type Context = { readonly config: Config; readonly signal: AbortSignal }
const dateLabel = (value: Date | string | null | undefined) =>
  value
    ? new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" })
    : ""

const row = (user: AdminUser, config: Config) => ({
  ...(user.image && { image: user.image }),
  id: user.id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerified,
  role: user.role ?? config.defaultRole,
  banned: user.banned === true,
  created: dateLabel(user.createdAt),
  banReason: user.banReason ?? "",
  banExpires: dateLabel(user.banExpires)
})
export async function permitted(
  client: AdminAuthClient,
  resource: "user" | "session",
  action: string,
  signal: AbortSignal
) {
  const result = await client.admin.hasPermission({
    permissions: { [resource]: [action] },
    fetchOptions: { signal }
  })
  return !result.error && Object.is(result.data.success, true)
}
export async function readPage(
  client: AdminAuthClient,
  {
    config,
    table,
    page,
    signal
  }: Context & { table: typeof Table.Type; page: number }
): Promise<typeof Page.Type> {
  try {
    const fetchOptions = { signal }
    const [canList, canCreate] = await Promise.all([
      permitted(client, "user", "list", signal),
      permitted(client, "user", "create", signal)
    ])
    const canSetRole =
      canCreate && (await permitted(client, "user", "set-role", signal))
    if (!canList) return Page.Denied({ canCreate, canSetRole })
    const params: AdminListUsersParams = {
      limit: config.pageSize,
      offset: page * config.pageSize,
      searchField: table.field,
      searchOperator: table.operator,
      ...(table.search.trim() && { searchValue: table.search.trim() }),
      sortBy: table.sort,
      sortDirection: table.direction,
      ...(table.status !== "all" && {
        filterField: "banned",
        filterOperator: "eq",
        filterValue: table.status === "banned"
      })
    }
    const [result, canGet] = await Promise.all([
      client.admin.listUsers({ query: params, fetchOptions }),
      permitted(client, "user", "get", signal)
    ])
    if (result.error) return Page.Failed()
    const { users, total } = result.data
    if (!Number.isSafeInteger(total) || total < 0) return Page.Failed()
    const clamped = getClampedTablePageIndex(page, config.pageSize, total)
    if (clamped !== page)
      return await readPage(client, { config, table, page: clamped, signal })
    return Page.Ready({
      page,
      total,
      users: Redacted.make(Array.map(users, (u) => row(u, config))),
      canCreate,
      canSetRole,
      canGet
    })
  } catch {
    return Page.Failed()
  }
}
export async function readInspector(
  client: AdminAuthClient,
  { config, id, signal }: Context & { id: string }
): Promise<typeof Inspector.Type> {
  try {
    if (
      !(await permitted(client, "user", "list", signal)) ||
      !(await permitted(client, "user", "get", signal))
    )
      return Inspector.Denied()
    const fetchOptions = { signal }
    const [detail, actor] = await Promise.all([
      client.admin.getUser({ query: { id }, fetchOptions }),
      client.getSession({ fetchOptions })
    ])
    if (!detail.data || detail.data.id !== id || !actor.data?.user.id)
      return Inspector.Failed()
    const other = actor.data.user.id !== id
    const user = detail.data
    const check = (action: string) => permitted(client, "user", action, signal)
    const [
      update,
      email,
      role,
      password,
      ban,
      remove,
      impersonate,
      adminTargetAllowed,
      sessions,
      revoke
    ] = await Promise.all([
      check("update"),
      check("set-email"),
      other && check("set-role"),
      check("set-password"),
      other && check("ban"),
      other && check("delete"),
      other && check("impersonate"),
      !isAdminTarget(
        { id: user.id, role: user.role ?? null },
        config.adminRoles,
        config.adminUserIds
      ) || check("impersonate-admins"),
      permitted(client, "session", "list", signal),
      other && permitted(client, "session", "revoke", signal)
    ])
    const response = sessions
      ? await client.admin.listUserSessions({ userId: id, fetchOptions })
      : undefined
    if (
      response &&
      (!response.data || response.data.sessions.some((s) => s.userId !== id))
    )
      return Inspector.Failed()
    return Inspector.Ready({
      detail: Redacted.make({
        user: row(user, config),
        additional: fieldDefaults(config, user),
        access: {
          update,
          email: update && email,
          role,
          password,
          ban,
          remove,
          impersonate: impersonate && adminTargetAllowed,
          sessions,
          revoke: sessions && revoke
        },
        sessions: Array.map(response?.data.sessions ?? [], (s) => ({
          id: s.id,
          created: dateLabel(s.createdAt),
          expires: dateLabel(s.expiresAt),
          label: s.userAgent || config.localization.sessions,
          ip: config.showIpAddress ? (s.ipAddress ?? "") : ""
        }))
      })
    })
  } catch {
    return Inspector.Failed()
  }
}
