import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { validRoleScopeId } from "./dynamic-role-create-commands"
import {
  DynamicRoleDetail,
  DynamicRoleDetailResult,
  DynamicRoleUpdateReceipt,
  DynamicRoleUpdateResult,
  matchesDynamicRoleDetail,
  matchesDynamicRoleUpdate,
  ReadDynamicRoleDetail,
  UpdateDynamicRole
} from "./dynamic-role-edit-commands"

const exact = { onExcessProperty: "error" } as const
const decodeDetail = Schema.decodeUnknownOption(DynamicRoleDetail, exact)
const decodeReceipt = Schema.decodeUnknownOption(
  DynamicRoleUpdateReceipt,
  exact
)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)
const editPath = (organizationId: string, roleId: string) =>
  `/api/auth/organization-settings/dynamic-role-edit/${encodeURIComponent(organizationId)}/${encodeURIComponent(roleId)}`
const privateRequest = {
  cache: "no-store",
  credentials: "same-origin",
  redirect: "error"
} as const

const detail = ReadDynamicRoleDetail.toLayer((scope) =>
  Effect.tryPromise({
    try: async (signal) => {
      const { organizationId, roleId } = scope
      if (
        !validRoleScopeId.test(organizationId) ||
        !validRoleScopeId.test(roleId)
      )
        return DynamicRoleDetailResult.Denied()
      const response = await fetch(editPath(organizationId, roleId), {
        ...privateRequest,
        method: "GET",
        signal
      })
      if ([401, 403, 404].includes(response.status))
        return DynamicRoleDetailResult.Denied()
      if (response.status !== 200) return DynamicRoleDetailResult.Unavailable()
      const decoded = decodeDetail(await response.json())
      return Option.isSome(decoded) &&
        matchesDynamicRoleDetail(decoded.value, scope)
        ? DynamicRoleDetailResult.Loaded({
            detail: Redacted.make(decoded.value)
          })
        : DynamicRoleDetailResult.Unavailable()
    },
    catch: () => DynamicRoleDetailResult.Unavailable()
  }).pipe(Effect.catch(Effect.succeed))
)

const update = UpdateDynamicRole.toLayer(
  ({ organizationId, roleId, permission }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (
          !validRoleScopeId.test(organizationId) ||
          !validRoleScopeId.test(roleId)
        )
          return DynamicRoleUpdateResult.Denied()
        const response = await fetch(editPath(organizationId, roleId), {
          ...privateRequest,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ permission: Redacted.value(permission) }),
          signal
        })
        const payload: unknown = await response.json()
        if (response.status === 200) {
          const decoded = decodeReceipt(payload)
          return Option.isSome(decoded) &&
            matchesDynamicRoleUpdate(decoded.value, { organizationId, roleId })
            ? DynamicRoleUpdateResult.Updated({ receipt: decoded.value })
            : DynamicRoleUpdateResult.Unconfirmed()
        }
        const decoded = decodeError(payload)
        if (Option.isNone(decoded)) return DynamicRoleUpdateResult.Unconfirmed()
        const { code } = decoded.value
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return DynamicRoleUpdateResult.Denied()
        if (
          (response.status === 400 && code === "INVALID_INPUT") ||
          (response.status === 503 && code === "UNAVAILABLE")
        )
          return DynamicRoleUpdateResult.Rejected()
        return DynamicRoleUpdateResult.Unconfirmed()
      },
      // The server may already have persisted the update. Never resend it.
      catch: () => DynamicRoleUpdateResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
)

export const dynamicRoleEditLiveLayer = () => Layer.merge(detail, update)
