import {
  AuthSettings,
  SignInEmail,
  SignInOutcome,
  SignInUsername,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlScene, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { authFromSettings } from "./auth"
import { expect, it } from "vitest"
import {
  signInFromSettings,
  ChallengeSignInEvent
} from "./sign-in-with-username"

it("forwards provider methods through configured Auth without emitting SignedIn", () => {
  const layer = Layer.mergeAll(
    AuthSettings.layer({
      authClient: createAuthClient(),
      plugins: [usernamePlugin()]
    }),
    TestHost.layer(),
    SignInEmail.toLayer(() => Effect.die("Unexpected email dispatch")),
    SignInUsername.toLayer(() =>
      Effect.succeed(
        SignInOutcome.cases.ChallengeRequired.make({ methods: ["otp", "totp"] })
      )
    )
  )
  return Effect.gen(function* () {
    const auth = yield* authFromSettings
    const play = yield* HtmlPlay.make(auth, {})
    yield* play.type(HtmlLocator.label("Username", { exact: true }), "someone")
    yield* play.type(
      HtmlLocator.label("Password", { exact: true }),
      "synthetic-password"
    )
    yield* play.submit(HtmlLocator.role("form", { name: "Sign In" }))
    expect(play.root.emitted).toStrictEqual([
      ChallengeSignInEvent.ChallengeRequired({ methods: ["otp", "totp"] })
    ])
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it.each([false, true])(
  "dispatches a challenge without accepting a session (username: %s)",
  (enabled) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const view = yield* signInFromSettings.pipe(
            Effect.provide(
              AuthSettings.layer({
                authClient: createAuthClient(),
                plugins: enabled
                  ? [usernamePlugin({ localization: { username: "Handle" } })]
                  : []
              })
            )
          )
          const scene = yield* HtmlScene.make(view, {})
          expect(
            scene.all(HtmlLocator.label(enabled ? "Email" : "Handle"))
          ).toHaveLength(0)
          const name = enabled ? "identifier" : "email"
          const value = enabled ? "someone" : "someone@example.test"
          scene
            .expect(HtmlLocator.label(enabled ? "Handle" : "Email"))
            .toHaveAttribute("type", enabled ? "text" : "email")
            .fire(HtmlLocator.role("form", { name: "Sign In" }), "submit", {
              fields: { [name]: value, password: "synthetic-password" },
              entries: [
                [name, value],
                ["password", "synthetic-password"]
              ]
            })
          const outcome = SignInOutcome.cases.ChallengeRequired.make({
            methods: ["otp"]
          })
          if (enabled)
            scene.expectExact(SignInUsername).resolve(SignInUsername, outcome)
          else scene.expectExact(SignInEmail).resolve(SignInEmail, outcome)
          scene.emitted(
            ChallengeSignInEvent.ChallengeRequired({ methods: ["otp"] })
          )
        })
      )
    )
)
