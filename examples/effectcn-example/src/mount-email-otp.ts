import { Effect, Layer, Option } from "effect"
import { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import {
  emailOtpFromSettings,
  EmailOtpEvent
} from "./components/auth/email-otp/email-otp"
import type { ExampleAuthRoot } from "./two-factor-root"

export function emailOtpForRoot(root: ExampleAuthRoot) {
  const entry = root.emailOtp
  return emailOtpFromSettings.pipe(
    Effect.map(
      Option.flatMap((component) =>
        entry
          ? Option.some(Component.provide(component, entry.layer))
          : Option.none()
      )
    ),
    Effect.provide(root.settings)
  )
}

export function mountEmailOtp(
  container: HTMLElement,
  root: ExampleAuthRoot,
  signedIn: () => void
) {
  document.title = "Sign In · EffectCN Example"
  emailOtpForRoot(root).pipe(
    Effect.map(
      Option.match({
        onNone: () => Layer.empty,
        onSome: (component) =>
          BrowserHost.mount(component, root.emailOtp?.props ?? {}, container, {
            onEmit: EmailOtpEvent.match({ SignedIn: signedIn })
          })
      })
    ),
    Layer.unwrap,
    Layer.launch,
    Effect.runFork
  )
}
