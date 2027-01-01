import {
  passkeyLocalization,
  passkeyPlugin,
  type PasskeyAuthClient
} from "@better-auth-ui/core/plugins/passkey"
import { Array, Effect, type Layer, Option, Record, Schema } from "effect"
import { Command } from "effect/ui"
import type { AuthSettings } from "./auth-layer"

export {
  passkeyPlugin,
  passkeyLocalization,
  isConditionalMediationAvailable,
  withPasskeyAutoFill,
  type PasskeyAuthenticatorAttachment,
  type PasskeyLocalization,
  type PasskeyPluginOptions
} from "@better-auth-ui/core/plugins/passkey"

const Resolved = Schema.Struct({
  autoFill: Schema.Boolean,
  authenticatorAttachment: Schema.optional(
    Schema.Literals(["platform", "cross-platform"])
  ),
  localization: Schema.Struct(
    Record.map(passkeyLocalization, () => Schema.String)
  )
})
export type PasskeyOptions = typeof Resolved.Type

export function readPasskeyOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<PasskeyOptions> {
  return Array.findFirst(
    settings.plugins,
    ({ id }) => id === passkeyPlugin.id
  ).pipe(Option.map(Schema.decodeUnknownSync(Resolved)))
}

export const SignInPasskeyOutcome = Schema.Literals([
  "SignedIn",
  "Cancelled",
  "Unavailable"
])

export class SignInPasskey extends Command.Service<SignInPasskey>()(
  "auth/SignInPasskey",
  {
    args: { autoFill: Schema.Boolean },
    success: SignInPasskeyOutcome
  }
) {}

type ProviderResult = { data: unknown; error: unknown }

type Client = {
  signIn: {
    passkey: (
      options: Parameters<PasskeyAuthClient["signIn"]["passkey"]>[0]
    ) => Promise<ProviderResult>
  }
  getSession: (options: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: { signal: AbortSignal; throw: false }
  }) => Promise<ProviderResult>
}

const isSession = Schema.is(
  Schema.Struct({
    session: Schema.Struct({
      id: Schema.NonEmptyString,
      userId: Schema.NonEmptyString
    }),
    user: Schema.Struct({ id: Schema.NonEmptyString })
  })
)

const isCancellation = Schema.is(
  Schema.Struct({
    code: Schema.Literals([
      "AUTH_CANCELLED",
      "ERROR_CEREMONY_ABORTED",
      "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"
    ])
  })
)

export function signInPasskeyLayer(client: Client): Layer.Layer<SignInPasskey> {
  return SignInPasskey.toLayer(({ autoFill }) =>
    Effect.tryPromise(
      async (signal): Promise<typeof SignInPasskeyOutcome.Type> => {
        const fetchOptions = {
          signal,
          throw: false,
          retry: 0,
          credentials: "same-origin",
          mode: "same-origin",
          redirect: "error",
          cache: "no-store"
        } as const
        const assertion = await client.signIn.passkey({
          autoFill,
          fetchOptions
        })
        signal.throwIfAborted()
        if (assertion.error !== null)
          return isCancellation(assertion.error) ? "Cancelled" : "Unavailable"
        const issued = assertion.data
        if (!isSession(issued) || issued.session.userId !== issued.user.id)
          return "Unavailable"

        const fresh = await client.getSession({
          query: { disableCookieCache: true, disableRefresh: true },
          fetchOptions
        })
        signal.throwIfAborted()
        return fresh.error === null &&
          isSession(fresh.data) &&
          fresh.data.session.id === issued.session.id &&
          fresh.data.session.userId === issued.user.id &&
          fresh.data.user.id === issued.user.id
          ? "SignedIn"
          : "Unavailable"
      }
    ).pipe(Effect.orElseSucceed(() => "Unavailable" as const))
  )
}
