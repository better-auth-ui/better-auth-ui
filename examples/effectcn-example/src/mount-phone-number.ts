import { Effect, Layer, Option } from "effect"
import { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import {
  phoneNumberSignInFromSettings,
  PhoneNumberSignInEvent
} from "./components/auth/phone-number/phone-number-sign-in"
import { continueTwoFactorSignIn } from "./two-factor-continuation"
import { fixtureContinuationMeta } from "./auth-redirect"
import type { ExampleAuthRoot } from "./two-factor-root"

export function phoneSignInForRoot(root: ExampleAuthRoot) {
  const phone = root.phoneNumber
  return phoneNumberSignInFromSettings.pipe(
    Effect.map(
      Option.flatMap((component) =>
        phone?.signInHref
          ? Option.some(Component.provide(component, phone.layer))
          : Option.none()
      )
    ),
    Effect.provide(root.settings)
  )
}

export function mountPhoneNumber(
  container: HTMLElement,
  root: ExampleAuthRoot,
  signedIn: () => void
) {
  document.title = "Sign In · EffectCN Example"
  phoneSignInForRoot(root).pipe(
    Effect.map(
      Option.match({
        onNone: () => Layer.empty,
        onSome: (component) =>
          BrowserHost.mount(component, {}, container, {
            onEmit: PhoneNumberSignInEvent.match({
              SignedIn: signedIn,
              ChallengeRequired: ({ methods }) => {
                const { name, content } = fixtureContinuationMeta
                const fixtureEnabled =
                  document.head.querySelector(
                    `meta[name="${name}"][content="${content}"]`
                  ) !== null
                continueTwoFactorSignIn(
                  container,
                  root,
                  methods,
                  new URL(window.location.href),
                  fixtureEnabled
                )
              }
            })
          })
      })
    ),
    Layer.unwrap,
    Layer.launch,
    Effect.runFork
  )
}
