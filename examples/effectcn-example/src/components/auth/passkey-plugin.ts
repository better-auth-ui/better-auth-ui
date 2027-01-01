import {
  AuthSettings,
  SignInPasskey,
  readPasskeyOptions,
  signInPasskeyLayer
} from "@better-auth-ui/effect-ui"
import { Effect, Layer, Option } from "effect"
import { Component } from "effect/ui"
import { PasskeyButtonRuntime } from "./passkey/button-runtime"

export {
  passkeyPlugin,
  type PasskeyPluginOptions
} from "@better-auth-ui/effect-ui"

type Client = Parameters<typeof signInPasskeyLayer>[0]

function supportsPasskey(
  client: AuthSettings["Service"]["authClient"]
): client is typeof client & Client {
  const signIn: unknown = client.signIn
  if (
    (typeof signIn !== "function" &&
      (typeof signIn !== "object" || signIn === null)) ||
    typeof client.getSession !== "function"
  )
    return false
  const action: unknown = Reflect.get(signIn, "passkey")
  // Better Auth returns a fresh callable route proxy for unknown paths, but a
  // registered plugin action (and an explicitly supplied method) has stable identity.
  return (
    typeof action === "function" && action === Reflect.get(signIn, "passkey")
  )
}

function registeredLayer({ authClient }: AuthSettings["Service"]) {
  return supportsPasskey(authClient)
    ? signInPasskeyLayer(authClient)
    : SignInPasskey.toLayer(() => Effect.succeed("Unavailable"))
}

export const BoundPasskeyButton = Component.provide(
  PasskeyButtonRuntime,
  Layer.unwrap(AuthSettings.pipe(Effect.map(registeredLayer)))
)

export function passkeyButtonSettings(settings: AuthSettings["Service"]) {
  const options = Option.getOrUndefined(readPasskeyOptions(settings))
  if (!options || !supportsPasskey(settings.authClient)) return null
  return {
    autoFill: options.autoFill,
    label: settings.localization.auth.continueWith.replace(
      "{{provider}}",
      () => options.localization.passkey
    ),
    error: settings.localization.errors.generic
  }
}

export function passkeyAction(settings: AuthSettings["Service"]) {
  const props = passkeyButtonSettings(settings)
  if (!props) return undefined
  return {
    Button: Component.provide(PasskeyButtonRuntime, registeredLayer(settings)),
    ...props
  }
}
export type PasskeyAction = ReturnType<typeof passkeyAction>
