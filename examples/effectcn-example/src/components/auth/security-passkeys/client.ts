// oxlint-disable eslint/no-underscore-dangle -- Effect UI discriminants use _tag.
import type { PasskeyAuthClient } from "@better-auth-ui/core/plugins/passkey"
import { AuthSettings, readPasskeyOptions } from "@better-auth-ui/effect-ui"
import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient, parseJSON } from "better-auth/client"
import { Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const authRedirectPath = "/auth/redirect"

export const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.NullOr(Schema.String),
  createdAt: Schema.String
})
const Rows = Schema.Array(Row)
const decodeRows = Schema.decodeUnknownSync(Rows)

export const List = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { rows: Rows },
  Failed: {},
  SignedOut: {}
})

export const attachmentField = {
  authenticatorAttachment: Schema.optional(
    Schema.Literals(["platform", "cross-platform"])
  )
}

export const Operation = UiSchema.TaggedEnum({
  Add: { name: Schema.String, ...attachmentField },
  Rename: { id: Schema.String, name: Schema.String },
  Delete: { id: Schema.String },
  Reauthenticate: {}
})

export const Result = Schema.Literals([
  "confirmed",
  "stale",
  "signed-out",
  "failed"
])

const requestPolicy = {
  credentials: "same-origin",
  redirect: "error",
  // Keep projected timestamps and date-like names in their wire-format strings.
  jsonParser: (text: string): unknown =>
    parseJSON(text, { strict: false, parseDates: false })
} as const

const legacyClient = () =>
  createAuthClient({
    plugins: [passkeyClient()],
    baseURL: window.location.origin,
    fetchOptions: requestPolicy
  })

type ManagementClient = Pick<PasskeyAuthClient, "passkey" | "signOut">

function supportsManagement(
  client: AuthSettings["Service"]["authClient"]
): client is typeof client & ManagementClient {
  const api: unknown = Reflect.get(client, "passkey")
  if (!api || (typeof api !== "object" && typeof api !== "function"))
    return false
  // Unregistered Better Auth routes return a fresh proxy on every access. The plugin's add action is stable.
  const add: unknown = Reflect.get(api, "addPasskey")
  return (
    typeof add === "function" &&
    add === Reflect.get(api, "addPasskey") &&
    ["listUserPasskeys", "updatePasskey", "deletePasskey"].every(
      (key) => typeof Reflect.get(api, key) === "function"
    )
  )
}

export function managementFromSettings(settings: AuthSettings["Service"]) {
  const options = readPasskeyOptions(settings)
  if (Option.isNone(options) || !supportsManagement(settings.authClient))
    return Option.none()
  return Option.some({ options: options.value, client: settings.authClient })
}

// Direct legacy commands have no settings layer. A registered app always uses its own client.
const binding = Effect.serviceOption(AuthSettings).pipe(
  Effect.map(
    Option.match({
      onNone: () => ({ client: legacyClient, fetchOptions: {} }),
      onSome: (settings) => ({
        client: () =>
          Option.getOrThrow(managementFromSettings(settings)).client,
        fetchOptions: requestPolicy
      })
    })
  )
)

export const ReadPasskeys = Command.make("ReadPasskeys", {}, () =>
  binding.pipe(
    Effect.flatMap(({ client, fetchOptions }) =>
      Effect.tryPromise({
        try: async (signal): Promise<typeof List.Type> => {
          const response = await client().passkey.listUserPasskeys({
            fetchOptions: { ...fetchOptions, signal }
          })
          if (response.error?.status === 401) return List.SignedOut()
          return response.error
            ? List.Failed()
            : List.Loaded({ rows: decodeRows(response.data) })
        },
        catch: () => undefined
      })
    ),
    Effect.orElseSucceed(List.Failed)
  )
)

export function signInToSecurity() {
  const continuation = `${authRedirectPath}?${new URLSearchParams({ next: "/settings/security" })}`
  return `/auth/sign-in?${new URLSearchParams({ returnTo: continuation })}`
}

export const ManagePasskey = Command.make(
  "ManagePasskey",
  { args: { operation: Operation } },
  ({ operation }) =>
    binding.pipe(
      Effect.flatMap(({ client, fetchOptions: policy }) =>
        Effect.tryPromise({
          try: async (signal): Promise<typeof Result.Type> => {
            const auth = client()
            const fetchOptions = { ...policy, signal }
            switch (operation._tag) {
              case "Add": {
                const { data, error } = await auth.passkey.addPasskey({
                  ...(operation.authenticatorAttachment && {
                    authenticatorAttachment: operation.authenticatorAttachment
                  }),
                  ...(operation.name && { name: operation.name }),
                  fetchOptions
                })
                if (
                  error &&
                  "code" in error &&
                  error.code === "SESSION_NOT_FRESH"
                )
                  return "stale"
                if (error?.status === 401) return "signed-out"
                return data?.id ? "confirmed" : "failed"
              }
              case "Rename": {
                const { data, error } = await auth.passkey.updatePasskey({
                  id: operation.id,
                  name: operation.name,
                  fetchOptions
                })
                if (error?.status === 401) return "signed-out"
                return data?.passkey.id === operation.id &&
                  data.passkey.name === operation.name
                  ? "confirmed"
                  : "failed"
              }
              case "Delete": {
                const { data, error } = await auth.passkey.deletePasskey({
                  id: operation.id,
                  fetchOptions
                })
                if (error?.status === 401) return "signed-out"
                return data?.status === true ? "confirmed" : "failed"
              }
              case "Reauthenticate": {
                const { data, error } = await auth.signOut({ fetchOptions })
                if (error?.status === 401 || data?.success === true) {
                  window.location.replace(signInToSecurity())
                  return "signed-out"
                }
                return "failed"
              }
              default: {
                return "failed"
              }
            }
          },
          catch: () => undefined
        })
      ),
      Effect.orElseSucceed(() => "failed" as const)
    )
)
