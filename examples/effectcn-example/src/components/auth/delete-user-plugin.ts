import {
  deleteUserLocalization,
  deleteUserPlugin
} from "@better-auth-ui/core/plugins/delete-user"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Context, Effect, Option, Record, Schema } from "effect"
import type { DeleteProgress } from "./security-delete-account/delete-form"

export {
  deleteUserPlugin,
  type DeleteUserPluginOptions
} from "@better-auth-ui/core/plugins/delete-user"

export const DeleteOptions = Schema.Struct({
  localization: Schema.Struct(
    Record.map(deleteUserLocalization, () => Schema.String)
  ),
  sendDeleteAccountVerification: Schema.Boolean
})

export const readDeleteUserOptions = (settings: AuthSettings["Service"]) =>
  Array.findFirst(
    settings.plugins,
    (plugin) => plugin.id === deleteUserPlugin.id
  ).pipe(Option.map(Schema.decodeUnknownSync(DeleteOptions)))

export class DeleteTransport extends Context.Service<
  DeleteTransport,
  {
    read: (
      signal: AbortSignal,
      verification: boolean
    ) => Promise<boolean | "signed-out">
    submit: (
      password: string | undefined,
      signal: AbortSignal
    ) => Promise<typeof DeleteProgress.Type>
  }
>()("auth/DeleteTransport") {}

function live(
  { authClient }: AuthSettings["Service"],
  verification: boolean
): DeleteTransport["Service"] {
  const policy = {
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store"
  } as const
  return {
    async read(signal) {
      const result = await authClient.listAccounts({
        fetchOptions: { ...policy, signal }
      })
      if (result.error?.status === 401) return "signed-out"
      if (result.error || !globalThis.Array.isArray(result.data))
        throw new Error("Accounts unavailable")
      return (
        !verification &&
        Array.some(
          result.data,
          (account) => account.providerId === "credential"
        )
      )
    },
    async submit(password, signal) {
      const result = await authClient.deleteUser(
        password === undefined ? {} : { password },
        { ...policy, signal }
      )
      if (
        result.error?.status === 401 ||
        result.error?.code === "SESSION_EXPIRED"
      )
        return "reauthentication-required"
      if (result.error || !result.data.success) return "failed"
      if (result.data.message === "Verification email sent")
        return "verification-sent"
      return result.data.message === "User deleted" ? "deleted" : "failed"
    }
  }
}

export const deleteBinding = Effect.gen(function* () {
  const maybeSettings = yield* Effect.serviceOption(AuthSettings)
  const maybeTransport = yield* Effect.serviceOption(DeleteTransport)
  return maybeSettings.pipe(
    Option.flatMap((settings) =>
      readDeleteUserOptions(settings).pipe(
        Option.map((options) => ({
          options,
          localization: settings.localization,
          transport: Option.getOrElse(maybeTransport, () =>
            live(settings, options.sendDeleteAccountVerification)
          )
        }))
      )
    )
  )
})
