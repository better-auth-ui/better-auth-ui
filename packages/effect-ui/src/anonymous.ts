import {
  anonymousPlugin,
  anonymousLocalization,
  type AnonymousAuthClient
} from "@better-auth-ui/core/plugins/anonymous"
import { Array, Effect, type Layer, Option, Record, Schema } from "effect"
import { Command } from "effect/ui"
import type { AuthSettings } from "./auth-layer"

export {
  anonymousPlugin,
  type AnonymousPluginOptions
} from "@better-auth-ui/core/plugins/anonymous"

const resolved = Schema.Struct({
  localization: Schema.Struct(
    Record.map(anonymousLocalization, () => Schema.String)
  )
})

export function readAnonymousOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<typeof resolved.Type> {
  return Array.findFirst(
    settings.plugins,
    ({ id }) => id === anonymousPlugin.id
  ).pipe(Option.map(Schema.decodeUnknownSync(resolved)))
}

export const SignInAnonymousOutcome = Schema.Literals([
  "Confirmed",
  "Unavailable"
])

export class SignInAnonymous extends Command.Service<SignInAnonymous>()(
  "auth/SignInAnonymous",
  { args: {}, success: SignInAnonymousOutcome }
) {}

type Client = Pick<AnonymousAuthClient, "getSession"> & {
  readonly signIn: Pick<AnonymousAuthClient["signIn"], "anonymous">
}

export function signInAnonymousLayer(
  client: Client
): Layer.Layer<SignInAnonymous> {
  return SignInAnonymous.toLayer(() =>
    Effect.tryPromise({
      try: async (signal): Promise<typeof SignInAnonymousOutcome.Type> => {
        const options = {
          signal,
          retry: 0,
          credentials: "same-origin",
          mode: "same-origin",
          redirect: "error"
        } as const
        const signedIn = await client.signIn.anonymous({
          fetchOptions: { ...options, throw: true }
        })
        const { data } = await client.getSession({
          query: { disableCookieCache: true },
          fetchOptions: options
        })
        const id = signedIn.user.id
        return typeof id === "string" &&
          id.length > 0 &&
          signedIn.user.isAnonymous === true &&
          data?.session.userId === id &&
          data.user.id === id &&
          data.user.isAnonymous === true
          ? "Confirmed"
          : "Unavailable"
      },
      catch: () => "Unavailable" as const
    }).pipe(Effect.orElseSucceed((failure) => failure))
  )
}
