import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { validRoleScopeId } from "./dynamic-role-create-commands"
import {
  DeleteDynamicRole,
  DynamicRoleDeleteOptions,
  DynamicRoleDeleteOptionsResult,
  DynamicRoleDeleteReceipt,
  DynamicRoleDeleteResult,
  matchesDeleteOptions,
  matchesDeleteReceipt,
  ReadDynamicRoleDeleteOptions
} from "./dynamic-role-delete-commands"

const root = "/api/auth/organization-settings"
const exact = { onExcessProperty: "error" } as const
const decodeOptions = Schema.decodeUnknownOption(
  DynamicRoleDeleteOptions,
  exact
)
const decodeReceipt = Schema.decodeUnknownOption(
  DynamicRoleDeleteReceipt,
  exact
)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)
const privateRequest = {
  cache: "no-store",
  credentials: "same-origin",
  redirect: "error"
} as const

const options = ReadDynamicRoleDeleteOptions.toLayer(({ organizationId }) =>
  Effect.tryPromise({
    try: async (signal) => {
      if (!validRoleScopeId.test(organizationId))
        return DynamicRoleDeleteOptionsResult.Denied()
      const response = await fetch(
        `${root}/dynamic-role-delete-options/${encodeURIComponent(organizationId)}`,
        { ...privateRequest, method: "GET", signal }
      )
      if ([401, 403, 404].includes(response.status))
        return DynamicRoleDeleteOptionsResult.Denied()
      if (response.status !== 200)
        return DynamicRoleDeleteOptionsResult.Unavailable()
      const decoded = decodeOptions(await response.json())
      return Option.isSome(decoded) &&
        matchesDeleteOptions(decoded.value, organizationId)
        ? DynamicRoleDeleteOptionsResult.Loaded({
            options: Redacted.make(decoded.value)
          })
        : DynamicRoleDeleteOptionsResult.Unavailable()
    },
    catch: () => DynamicRoleDeleteOptionsResult.Unavailable()
  }).pipe(Effect.catch(Effect.succeed))
)

const remove = DeleteDynamicRole.toLayer(({ organizationId, roleId }) =>
  Effect.tryPromise({
    try: async (signal) => {
      if (
        !validRoleScopeId.test(organizationId) ||
        !validRoleScopeId.test(roleId)
      )
        return DynamicRoleDeleteResult.Denied()
      const response = await fetch(
        `${root}/dynamic-role-delete/${encodeURIComponent(organizationId)}/${encodeURIComponent(roleId)}`,
        {
          ...privateRequest,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          signal
        }
      )
      const payload: unknown = await response.json()
      if (response.status === 200) {
        const decoded = decodeReceipt(payload)
        return Option.isSome(decoded) &&
          matchesDeleteReceipt(decoded.value, { organizationId, roleId })
          ? DynamicRoleDeleteResult.Deleted({ receipt: decoded.value })
          : DynamicRoleDeleteResult.Unconfirmed()
      }
      const decoded = decodeError(payload)
      if (Option.isNone(decoded)) return DynamicRoleDeleteResult.Unconfirmed()
      const { code } = decoded.value
      if (
        (response.status === 401 && code === "UNAUTHENTICATED") ||
        (response.status === 403 && code === "FORBIDDEN") ||
        (response.status === 404 && code === "NOT_FOUND")
      )
        return DynamicRoleDeleteResult.Denied()
      if (response.status === 409 && code === "ROLE_IN_USE")
        return DynamicRoleDeleteResult.InUse()
      if (
        (response.status === 400 && code === "INVALID_INPUT") ||
        (response.status === 503 && code === "UNAVAILABLE")
      )
        return DynamicRoleDeleteResult.Unavailable()
      return DynamicRoleDeleteResult.Unconfirmed()
    },
    // The provider may have already deleted this role. Never replay the POST.
    catch: () => DynamicRoleDeleteResult.Unconfirmed()
  }).pipe(Effect.catch(Effect.succeed))
)

export const dynamicRoleDeleteLiveLayer = () => Layer.merge(options, remove)
