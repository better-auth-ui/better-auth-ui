import {
  AuthSettings,
  SignInEmail,
  SignInOutcome,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  SignUpOutcome
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Effect, Layer, Redacted } from "effect"
import { expect, it } from "vitest"
import { Auth } from "./components/auth/auth"
import { authWithSignUpFromSettings } from "./components/auth/auth-with-sign-up"

const passwordInput = HtmlLocator.label("Password", { exact: true })
const signIn = HtmlLocator.role("form", { name: "Sign In" })
const signUp = HtmlLocator.role("form", { name: "Sign Up" })
const settings = AuthSettings.layer({
  authClient: createAuthClient({ baseURL: "http://127.0.0.1:9" }),
  emailAndPassword: { strengthMeter: false }
})

const name = "Synthetic name"
const email = "synthetic@example.test"
const password = "synthetic-password"

const signInFixture = SignInEmail.toLayer(() =>
  Effect.succeed(SignInOutcome.cases.Accepted.make({}))
)

const authProps = { exampleLayout: true, signUpHref: "/host/register" }

const noLegacy = () => Effect.die("Unexpected legacy dispatch")

it("leaves default Auth sign-in-only even when the host supplies a sign-up link", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Auth, authProps)
        yield* play.expect(signIn).toExist()
        yield* play.expect(signUp).toBeAbsent()
        yield* play.expect(Locator.attr("href", "/host/register")).toExist()
        expect(play.root.emitted).toStrictEqual([])
      }).pipe(Effect.provide(Layer.merge(TestHost.layer(), signInFixture)))
    )
  ))

it.each([undefined, "sign-in"] as const)(
  "delegates %s to default Auth and forwards the same signed-in event",
  (view) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const component = yield* authWithSignUpFromSettings
          const play = yield* HtmlPlay.make(component, { ...authProps, view })
          yield* play.expect(signIn).toExist()
          yield* play.expect(signUp).toBeAbsent()
          yield* play.expect(Locator.attr("href", "/host/register")).toExist()
          yield* play.type(HtmlLocator.label("Email", { exact: true }), email)
          yield* play.type(passwordInput, password)
          yield* play.submit(signIn)
          expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              settings,
              TestHost.layer(),
              signInFixture,
              SignUpWithEmail.toLayer(() => Effect.never)
            )
          )
        )
      )
    )
)

it.each(["legacy", "detailed"] as const)(
  "renders explicit email-only sign-up and forwards only confirmed %s success",
  (mode) => {
    const attempts: unknown[] = []
    const register = (args: Parameters<typeof SignUpWithEmail.make>[0]) =>
      Effect.sync(() => {
        attempts.push({
          keys: Object.keys(args).sort(),
          name: Redacted.value(args.name),
          email: Redacted.value(args.email),
          password: Redacted.value(args.password)
        })
        return attempts.length === 1
          ? SignUpOutcome.cases.Unconfirmed.make({})
          : SignUpOutcome.cases.Accepted.make({})
      })

    const legacy = SignUpWithEmail.toLayer(
      mode === "legacy" ? register : noLegacy
    )
    const bind =
      mode === "legacy"
        ? authWithSignUpFromSettings
        : authWithSignUpFromSettings.pipe(
            Effect.provide(SignUpWithEmailDetailed.toLayer(register))
          )
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const component = yield* bind
          const play = yield* HtmlPlay.make(component, {
            view: "sign-up",
            signInHref: "/host/login"
          })
          yield* play.expect(signIn).toBeAbsent()
          yield* play.expect(signUp).toExist()
          yield* play.expect(Locator.attr("name", "username")).toBeAbsent()
          yield* play.expect(Locator.attr("href", "/host/login")).toExist()

          // Uncontrolled name and email have no handlers for HtmlPlay.type.
          const fields = { name, email, password }
          const submit = play.fire(signUp, "submit", {
            fields,
            entries: Object.entries(fields)
          })
          yield* submit
          expect(play.root.emitted).toStrictEqual([])
          yield* submit
          expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])

          const expected = {
            keys: ["email", "name", "password"],
            name,
            email,
            password
          }
          expect(attempts).toStrictEqual([expected, expected])
        }).pipe(
          Effect.provide(
            Layer.mergeAll(settings, TestHost.layer(), signInFixture, legacy)
          )
        )
      )
    )
  }
)
