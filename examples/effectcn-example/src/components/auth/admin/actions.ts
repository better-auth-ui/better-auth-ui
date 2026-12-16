import {
  parseAdditionalFieldValue,
  getAdditionalFieldSubmitValues,
  validateAdditionalFieldRequired,
  validateAdditionalFieldValue,
  type AdditionalFieldFormValues
} from "@better-auth-ui/core"
import type { AdminAuthClient } from "@better-auth-ui/core/plugins/admin"
import { Redacted, Schema } from "effect"
import {
  adminFields,
  Inspector,
  permitted,
  readInspector,
  type Config
} from "./runtime"

export const Action = Schema.Literals([
  "create",
  "profile",
  "password",
  "ban",
  "unban",
  "remove",
  "impersonate",
  "revoke",
  "revokeAll"
])
export const Entries = Schema.Array(
  Schema.Tuple([Schema.String, Schema.String])
)
async function additionalValues(config: Config, values: Map<string, string>) {
  const fields = adminFields(config)
  const parsed: AdditionalFieldFormValues = {}
  for (const field of fields) {
    if (field.readOnly) continue
    const raw = values.get(`additional.${field.name}`)
    const value = parseAdditionalFieldValue(field, raw)
    if (
      (raw && value === undefined) ||
      validateAdditionalFieldRequired(field, value ?? null, "invalid") ||
      (await validateAdditionalFieldValue(field, value ?? null))
    )
      return null
    if (value !== undefined) parsed[field.name] = value
  }
  return getAdditionalFieldSubmitValues(fields, parsed)
}

export async function submitAction(
  client: AdminAuthClient,
  {
    config,
    id,
    action,
    entries,
    signal
  }: {
    config: Config
    id: string
    action: typeof Action.Type
    entries: typeof Entries.Type
    signal: AbortSignal
  }
): Promise<boolean> {
  try {
    const values = new Map(entries)
    const field = (key: string) => values.get(key) ?? ""
    const fetchOptions = { signal }
    const roles = entries.filter(([k]) => k === "role").map(([, v]) => v)
    if (
      roles.some((r) => !config.roles.includes(r)) ||
      (!config.allowMultipleRoles && roles.length > 1)
    )
      return false
    // Better Auth types name its default roles; runtime configuration can supply custom roles.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const role = roles as ("user" | "admin")[]
    if (action === "create") {
      if (
        !field("name").trim() ||
        !field("email").trim() ||
        !field("password") ||
        !(await permitted(client, "user", "create", signal))
      )
        return false
      const withRoles =
        roles.length > 0 &&
        (await permitted(client, "user", "set-role", signal))
      const additional = await additionalValues(config, values)
      if (!additional) return false
      const res = await client.admin.createUser({
        email: field("email"),
        name: field("name"),
        password: field("password"),
        data: { ...additional, emailVerified: values.has("verified") },
        ...(withRoles && { role }),
        fetchOptions
      })
      return !!res.data?.user.id
    }
    const result = await readInspector(client, { config, id, signal })
    if (!Inspector.is("Ready")(result)) return false
    const { user, access } = Redacted.value(result.detail)
    const target = { userId: user.id, fetchOptions }
    const actions = {
      profile: async () => {
        if (!access.update && !access.role) return false
        if (access.update) {
          if (!field("name").trim() || (access.email && !field("email").trim()))
            return false
          const additional = await additionalValues(config, values)
          if (!additional) return false
          const update = await client.admin.updateUser({
            ...target,
            data: {
              ...additional,
              name: field("name").trim(),
              ...(access.email && {
                email: field("email").trim(),
                emailVerified: values.has("verified")
              })
            }
          })
          if (update.data?.id !== id) return false
        }
        if (access.role && role.length > 0) {
          const changed = await client.admin.setRole({ ...target, role })
          return changed.data?.user.id === id
        }
        return access.update
      },
      password: async () =>
        access.password &&
        !!field("password") &&
        (
          await client.admin.setUserPassword({
            ...target,
            newPassword: field("password")
          })
        ).data?.status === true,
      ban: async () => {
        const duration = field("days")
        const seconds = Number(duration) * 86_400
        if (
          !access.ban ||
          user.banned ||
          (duration &&
            (!Number.isSafeInteger(Number(duration)) ||
              !Number.isSafeInteger(seconds) ||
              seconds <= 0))
        )
          return false
        return (
          (
            await client.admin.banUser({
              ...target,
              ...(duration && { banExpiresIn: seconds }),
              ...(field("reason").trim() && {
                banReason: field("reason").trim()
              })
            })
          ).data?.user.id === id
        )
      },
      unban: async () =>
        access.ban &&
        user.banned &&
        (await client.admin.unbanUser(target)).data?.user.id === id,
      remove: async () =>
        access.remove &&
        (await client.admin.removeUser(target)).data?.success === true,
      impersonate: async () =>
        access.impersonate &&
        (await client.admin.impersonateUser(target)).data?.user.id === id,
      revokeAll: async () =>
        access.revoke &&
        (await client.admin.revokeUserSessions(target)).data?.success === true,
      revoke: async () => {
        if (!access.revoke) return false
        const list = await client.admin.listUserSessions(target)
        const session = list.data?.sessions.find(
          (s) => s.id === field("sessionId") && s.userId === id
        )
        if (!session?.token) return false
        return (
          (
            await client.admin.revokeUserSession({
              sessionToken: session.token,
              fetchOptions
            })
          ).data?.success === true
        )
      }
    }
    return await actions[action]()
  } catch {
    return false
  }
}
