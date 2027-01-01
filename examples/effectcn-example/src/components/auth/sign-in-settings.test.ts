import {
  AuthSettings,
  magicLinkPlugin,
  SignInEmail,
  SignInOutcome,
  SignInUsername,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlScene, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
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

it("keeps magic link available without a password form when credentials are disabled", () =>
  Effect.gen(function* () {
    const view = yield* signInFromSettings
    const scene = yield* HtmlScene.make(view, { accountFooter: true })
    expect(scene.all(HtmlLocator.role("form"))).toHaveLength(0)
    expect(scene.all(HtmlLocator.label("Password"))).toHaveLength(0)
    scene
      .expect(HtmlLocator.role("link", { name: "Continue with Magic Link" }))
      .toHaveAttribute("href", "/auth/magic-link")
  }).pipe(
    Effect.provide(
      AuthSettings.layer({
        authClient: createAuthClient(),
        emailAndPassword: { enabled: false },
        plugins: [magicLinkPlugin()]
      })
    ),
    Effect.scoped,
    Effect.runPromise
  ))

it.each(["1234567", "a".repeat(129)])(
  "submits existing passwords outside the default registration limits (%#)",
  (password) =>
    Effect.gen(function* () {
      const view = yield* signInFromSettings
      const scene = yield* HtmlScene.make(view, {})
      const email = "someone@example.test"
      expect(scene.all(Locator.attr("minlength", "8"))).toHaveLength(0)
      expect(scene.all(Locator.attr("maxlength", "128"))).toHaveLength(0)
      scene
        .fire(HtmlLocator.role("form", { name: "Sign In" }), "submit", {
          fields: { email, password },
          entries: [
            ["email", email],
            ["password", password]
          ]
        })
        .expectExact(SignInEmail)
        .resolve(SignInEmail, SignInOutcome.cases.Accepted.make({}))
        .emitted(ChallengeSignInEvent.SignedIn())
    }).pipe(
      Effect.provide(AuthSettings.layer({ authClient: createAuthClient() })),
      Effect.scoped,
      Effect.runPromise
    )
)

it("uses configured sign-in labels, validation and request errors", () =>
  Effect.gen(function* () {
    const view = yield* signInFromSettings
    const scene = yield* HtmlScene.make(view, {})
    const form = HtmlLocator.role("form", { name: "Anmelden" })
    expect(scene.all(form)).toHaveLength(1)
    const email = "someone@example.test"
    const password = "synthetic-password"
    scene
      .expect(HtmlLocator.label("Passwort", { exact: true }))
      .toHaveAttribute("type", "password")
      .fire(form, "submit", { fields: { email }, entries: [["email", email]] })
      .expect(Locator.text("Pflichtfeld"))
      .toExist()
      .fire(form, "submit", {
        fields: { email, password },
        entries: [
          ["email", email],
          ["password", password]
        ]
      })
      .resolve(
        SignInEmail,
        SignInOutcome.cases.Rejected.make({ reason: "rateLimited" })
      )
      .expect(Locator.text("Zu viele Versuche"))
      .toExist()
  }).pipe(
    Effect.provide(
      AuthSettings.layer({
        authClient: createAuthClient(),
        localization: {
          auth: {
            signIn: "Anmelden",
            password: "Passwort",
            fieldRequired: "Pflichtfeld"
          },
          errors: { rateLimited: "Zu viele Versuche" }
        }
      })
    ),
    Effect.scoped,
    Effect.runPromise
  ))
