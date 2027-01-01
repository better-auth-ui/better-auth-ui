import { getSafeRedirectTo } from "@better-auth-ui/core"
import {
  magicLinkLocalization,
  magicLinkPlugin,
  type MagicLinkAuthClient
} from "@better-auth-ui/core/plugins/magic-link"
import {
  Array,
  Effect,
  type Layer,
  Option,
  Record,
  Redacted,
  Schema
} from "effect"
import { Command } from "effect/ui"
import type { AuthSettings } from "./auth-layer"

export {
  magicLinkPlugin,
  magicLinkLocalization,
  type MagicLinkLocalization,
  type MagicLinkPluginOptions
} from "@better-auth-ui/core/plugins/magic-link"

const Resolved = Schema.Struct({
  localization: Schema.Struct(
    Record.map(magicLinkLocalization, () => Schema.String)
  ),
  viewPaths: Schema.Struct({
    auth: Schema.Struct({
      magicLink: Schema.String,
      magicLinkSent: Schema.String
    })
  })
})

export type MagicLinkOptions = typeof Resolved.Type

export function readMagicLinkOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<MagicLinkOptions> {
  return Array.findFirst(
    settings.plugins,
    ({ id }) => id === magicLinkPlugin.id
  ).pipe(Option.map(Schema.decodeUnknownSync(Resolved)))
}

export const RequestMagicLinkOutcome = Schema.Literals([
  "Acknowledged",
  "Unavailable"
])

const Callback = Schema.optionalKey(Schema.Redacted(Schema.String))

export class RequestMagicLink extends Command.Service<RequestMagicLink>()(
  "auth/RequestMagicLink",
  {
    args: {
      email: Schema.Redacted(Schema.String),
      callbackURL: Callback,
      newUserCallbackURL: Callback,
      errorCallbackURL: Callback
    },
    success: RequestMagicLinkOutcome
  }
) {}

const isAcknowledgement = Schema.is(
  Schema.Struct({ status: Schema.Literal(true) })
)

function callbackDestination(value: Redacted.Redacted, origin: string) {
  const path = getSafeRedirectTo(Redacted.value(value), origin)
  // Better Auth decodes the callback again when consuming the one-time link.
  try {
    const decoded = decodeURIComponent(path)
    if (decoded !== "/" && getSafeRedirectTo(decoded, origin) === "/")
      return "/"
    return path
  } catch {
    return "/"
  }
}

export function requestMagicLinkLayer(
  client: { readonly signIn: Pick<MagicLinkAuthClient["signIn"], "magicLink"> },
  origin: string
): Layer.Layer<RequestMagicLink> {
  return RequestMagicLink.toLayer(
    ({ email, callbackURL, newUserCallbackURL, errorCallbackURL }) =>
      Effect.tryPromise({
        try: async (signal): Promise<typeof RequestMagicLinkOutcome.Type> => {
          const reply = await client.signIn.magicLink({
            email: Redacted.value(email),
            ...(callbackURL && {
              callbackURL: callbackDestination(callbackURL, origin)
            }),
            ...(newUserCallbackURL && {
              newUserCallbackURL: callbackDestination(
                newUserCallbackURL,
                origin
              )
            }),
            ...(errorCallbackURL && {
              errorCallbackURL: callbackDestination(errorCallbackURL, origin)
            }),
            fetchOptions: {
              signal,
              throw: true,
              retry: 0,
              mode: "same-origin",
              credentials: "same-origin",
              redirect: "error"
            }
          })
          return isAcknowledgement(reply) ? "Acknowledged" : "Unavailable"
        },
        catch: () => "Unavailable" as const
      }).pipe(Effect.orElseSucceed((failure) => failure))
  )
}
