import { Effect, Layer, Option, Redacted, Schema } from "effect"
import {
  DynamicRoleCatalogue,
  DynamicRoleResult,
  ReadDynamicRoleCatalogue
} from "./dynamic-role-commands"
import {
  CreateDynamicRole,
  DynamicRoleCreateResult,
  DynamicRoleOptions,
  DynamicRoleOptionsResult,
  DynamicRoleReceipt,
  matchesDynamicRoleReceipt,
  ReadDynamicRoleOptions,
  validRoleOptions,
  validRoleScopeId
} from "./dynamic-role-create-commands"
import { dynamicRoleDeleteLiveLayer } from "./dynamic-role-delete-live"
import { dynamicRoleEditLiveLayer } from "./dynamic-role-edit-live"

const exact = { onExcessProperty: "error" } as const
const decodeCatalogue = Schema.decodeUnknownOption(DynamicRoleCatalogue, exact)
const decodeOptions = Schema.decodeUnknownOption(DynamicRoleOptions, exact)
const decodeReceipt = Schema.decodeUnknownOption(DynamicRoleReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)
const createPath = (organizationId: string) =>
  `/api/auth/organization-settings/dynamic-role-create/${encodeURIComponent(organizationId)}`

const catalogueLayer = () =>
  ReadDynamicRoleCatalogue.toLayer(({ organizationId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validRoleScopeId.test(organizationId))
          return DynamicRoleResult.Denied()
        const response = await fetch(
          `/api/auth/organization-settings/dynamic-roles/${encodeURIComponent(organizationId)}`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        if ([401, 403, 404].includes(response.status))
          return DynamicRoleResult.Denied()
        if (response.status !== 200) return DynamicRoleResult.Unavailable()
        const decoded = decodeCatalogue(await response.json())
        if (
          Option.isNone(decoded) ||
          decoded.value.organizationId !== organizationId
        ) {
          return DynamicRoleResult.Unavailable()
        }
        const { roles } = decoded.value
        if (new Set(roles.map(({ id }) => id)).size !== roles.length) {
          return DynamicRoleResult.Unavailable()
        }
        return DynamicRoleResult.Loaded({
          catalogue: Redacted.make(decoded.value)
        })
      },
      catch: () => DynamicRoleResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )

const optionsLayer = () =>
  ReadDynamicRoleOptions.toLayer(({ organizationId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validRoleScopeId.test(organizationId))
          return DynamicRoleOptionsResult.Denied()
        const response = await fetch(createPath(organizationId), {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal
        })
        if ([401, 403, 404].includes(response.status))
          return DynamicRoleOptionsResult.Denied()
        if (response.status !== 200)
          return DynamicRoleOptionsResult.Unavailable()
        const decoded = decodeOptions(await response.json())
        return Option.isSome(decoded) &&
          validRoleOptions(decoded.value, organizationId)
          ? DynamicRoleOptionsResult.Loaded({
              options: Redacted.make(decoded.value)
            })
          : DynamicRoleOptionsResult.Unavailable()
      },
      catch: () => DynamicRoleOptionsResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )

const createLayer = () =>
  CreateDynamicRole.toLayer(({ organizationId, draft }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const { role, permission } = Redacted.value(draft)
        const name = role.trim()
        if (!validRoleScopeId.test(organizationId) || !name)
          return DynamicRoleCreateResult.Invalid()
        const response = await fetch(createPath(organizationId), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: name, permission }),
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal
        })
        const payload: unknown = await response.json()
        if (response.status === 201) {
          const receipt = decodeReceipt(payload)
          return Option.isSome(receipt) &&
            matchesDynamicRoleReceipt(receipt.value, organizationId, {
              role: name,
              permission
            })
            ? DynamicRoleCreateResult.Created({
                receipt: Redacted.make(receipt.value)
              })
            : DynamicRoleCreateResult.Unconfirmed()
        }
        const error = decodeError(payload)
        if (Option.isNone(error)) return DynamicRoleCreateResult.Unconfirmed()
        const { code } = error.value
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return DynamicRoleCreateResult.Denied()
        if (response.status === 400 && code === "INVALID_INPUT")
          return DynamicRoleCreateResult.Invalid()
        if (response.status === 409 && code === "ROLE_NAME_TAKEN")
          return DynamicRoleCreateResult.NameTaken()
        if (response.status === 409 && code === "ROLE_LIMIT_REACHED")
          return DynamicRoleCreateResult.LimitReached()
        if (response.status === 503 && code === "UNAVAILABLE")
          return DynamicRoleCreateResult.Unavailable()
        return DynamicRoleCreateResult.Unconfirmed()
      },
      // An interrupted or malformed response may follow a committed write. Do not replay it.
      catch: () => DynamicRoleCreateResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )

export const dynamicRoleLiveLayer = () =>
  Layer.mergeAll(
    catalogueLayer(),
    optionsLayer(),
    createLayer(),
    dynamicRoleEditLiveLayer(),
    dynamicRoleDeleteLiveLayer()
  )
