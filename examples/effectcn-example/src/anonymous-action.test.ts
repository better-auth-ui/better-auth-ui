import { anonymousPlugin } from "./components/auth/anonymous-plugin"
import {
  AuthSettings,
  SignInAnonymous,
  SignInEmail,
  SignInOutcome,
  SignUpWithEmail,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { MessageLog } from "effect/ui"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { SignIn, signInFromSettings } from "./components/auth/sign-in"
import {
  guestRegistration,
  signUpFromSettings,
  signUpWithEmailFromSettings
} from "./components/auth/sign-up"

it("keeps guest state out of ordinary sign-in history", () => {
  const log = MessageLog.makeMemory()
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(SignIn, {})
    yield* play.type(HtmlLocator.label("Email"), "fixture@example.test")
    yield* play.type(
      HtmlLocator.label("Password", { exact: true }),
      "synthetic-password"
    )
    yield* play.submit(HtmlLocator.role("form", { name: "Sign In" }))
    const encoder = MessageLog.makeEncoder()
    const history = JSON.stringify(
      log.entries().map((entry) => encoder.encode(entry))
    )
    expect(history).toContain('"Pending"')
    expect(history).not.toContain('"guest"')
  }).pipe(
    Effect.provideService(MessageLog.MessageLog, log),
    Effect.provide(
      Layer.merge(
        TestHost.layer(),
        SignInEmail.toLayer(() =>
          Effect.succeed(
            SignInOutcome.cases.Rejected.make({ reason: "credentials" })
          )
        )
      )
    ),
    Effect.scoped,
    Effect.runPromise
  )
})

it.each([false, true])(
  "composes a localized non-submit guest action only when registered (enabled: %s)",
  async (enabled) => {
    const guest = HtmlLocator.role("button", { name: "Enter as visitor" })
    for (const username of [false, true]) {
      const layer = AuthSettings.layer({
        authClient: createAuthClient(),
        emailAndPassword: { strengthMeter: false },
        plugins: [
          ...(enabled
            ? [
                anonymousPlugin({
                  localization: { continueAsGuest: "Enter as visitor" }
                })
              ]
            : []),
          ...(username ? [usernamePlugin()] : [])
        ]
      })
      await Effect.gen(function* () {
        const signIn = yield* signInFromSettings
        const signUp = username
          ? yield* signUpFromSettings
          : yield* signUpWithEmailFromSettings
        const login = yield* HtmlScene.make(signIn, {})
        const register = yield* HtmlScene.make(signUp.component, {})
        for (const scene of [login, register]) {
          expect(scene.all(guest)).toHaveLength(enabled ? 1 : 0)
          if (enabled) scene.expect(guest).toHaveAttribute("type", "button")
        }
      }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
    }
  }
)

it.each(["Confirmed", "Unavailable"] as const)(
  "does not turn guest %s into a registration event",
  (outcome) =>
    Effect.gen(function* () {
      const registration = yield* guestRegistration.signUpWithEmailFromSettings
      if (registration.mode !== "legacy")
        throw new Error("Unexpected detailed command")
      const play = yield* HtmlPlay.make(registration.component, {})
      yield* play.click(
        HtmlLocator.role("button", { name: "Continue as guest" })
      )
      expect(play.root.emitted).toStrictEqual(
        outcome === "Confirmed" ? [{ _tag: "GuestSignedIn" }] : []
      )
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          AuthSettings.layer({
            authClient: createAuthClient(),
            plugins: [anonymousPlugin()],
            emailAndPassword: { strengthMeter: false }
          }),
          TestHost.layer(),
          SignInAnonymous.toLayer(() => Effect.succeed(outcome)),
          SignUpWithEmail.toLayer(() =>
            Effect.die("Guest action submitted registration")
          )
        )
      ),
      Effect.scoped,
      Effect.runPromise
    )
)
