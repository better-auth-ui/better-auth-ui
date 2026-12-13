import {
  AuthSettings,
  SignUpEmail,
  SignUpEmailDetailed,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  localization,
  SignUpOutcome,
  SignUpEmailDetailedOutcome
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect, Layer, Match, Redacted } from "effect"
import { expect, it } from "vitest"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import {
  SignUp,
  signUpFromSettings,
  signUpWithEmailFromSettings
} from "./components/auth/sign-up"

const meter = Locator.attr("data-slot", "password-strength-meter")
const meterStatus = Locator.inside(meter, Locator.attr("aria-live", "polite"))
const {
  passwordStrength,
  passwordWeak,
  passwordFair,
  passwordGood,
  passwordStrong
} = localization.auth

const meterMount = (title = passwordStrength, weak = passwordWeak) =>
  ObservePasswordStrength({
    copy: {
      passwordStrength: title,
      passwordWeak: weak,
      passwordFair,
      passwordGood,
      passwordStrong
    },
    minLength: 8
  })

it("renders the meter for a direct AuthSettings provider with the original service shape", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const {
          authClient,
          locale,
          localization: resolvedCopy,
          plugins,
          additionalFields
        } = yield* AuthSettings.pipe(
          Effect.provide(AuthSettings.layer({ authClient: createAuthClient() }))
        )
        const previousSettings = Layer.succeed(AuthSettings, {
          authClient,
          locale,
          localization: resolvedCopy,
          plugins,
          additionalFields
        })
        const registration = yield* signUpFromSettings.pipe(
          Effect.provide(previousSettings)
        )
        expect(registration.mode).toBe("legacy")
        if (registration.mode !== "legacy") {
          return
        }

        const scene = yield* HtmlScene.make(registration.component, {})
        scene.expect(meter).toHaveAttribute("hidden", "")
        scene.expectMount(meter, meterMount()).expectExact()
      })
    )
  ))

it.each(["legacy", "detailed"] as const)(
  "uses the root meter setting in %s mode",
  (mode) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const authClient = createAuthClient({
            baseURL: "http://127.0.0.1:9"
          })
          for (const enabled of [false, true]) {
            const settings = AuthSettings.layer({
              authClient,
              emailAndPassword: { strengthMeter: enabled },
              localization: {
                auth: { passwordStrength: "Fortaleza", passwordWeak: "Débil" }
              }
            })
            const layer =
              mode === "legacy"
                ? settings
                : Layer.merge(
                    settings,
                    SignUpEmailDetailed.toLayer(() => Effect.never)
                  )
            const registration = yield* signUpFromSettings.pipe(
              Effect.provide(layer)
            )
            expect(registration.mode).toBe(mode)
            const scene = yield* Match.value(registration).pipe(
              Match.discriminatorsExhaustive("mode")({
                legacy: ({ component }) => HtmlScene.make(component, {}),
                detailed: ({ component }) => HtmlScene.make(component, {})
              })
            )
            if (enabled) {
              scene.expect(meter).toHaveAttribute("hidden", "")
              scene.expectMount(meter, meterMount("Fortaleza", "Débil"))
            } else {
              scene.expect(meter).toBeAbsent()
            }
            scene.expectExact()
          }
        })
      )
    )
)

it("redacts every field at submit, disables the form while pending, and shows a generic failure", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SignUp, {
          exampleLayout: true,
          signInHref: "/auth/sign-in"
        })
        const fields = {
          name: "Synthetic name",
          email: "synthetic@example.test",
          username: "synthetic.user",
          password: " synthetic-password "
        }
        const form = HtmlLocator.role("form", { name: "Sign Up" })
        const submit = HtmlLocator.role("button", { name: "Sign Up" })
        const alert = HtmlLocator.role("alert")
        const password = HtmlLocator.label("Password", { exact: true })
        const link = HtmlLocator.role("link", { name: /^Sign In$/u })
        scene
          .expect(HtmlLocator.label("Username", { exact: true }))
          .toExist()
          .expect(
            HtmlLocator.role("button", { name: "Continue with Email Code" })
          )
          .toBeDisabled()
          .expect(meter)
          .toHaveAttribute("hidden", "")
          .expect(meterStatus)
          .toHaveAttribute("aria-atomic", "true")
          .expectMount(meter, meterMount())
          .expectExact()
          .expect(link)
          .toHaveAttribute("href", "/auth/sign-in")
          .fire(
            HtmlLocator.role("button", { name: "Show password" }),
            "click",
            {}
          )
          .expect(password)
          .toHaveAttribute("type", "text")
          .fire(form, "submit", { fields, entries: Object.entries(fields) })
          .expectExact(
            SignUpEmail.make({
              name: Redacted.make(fields.name),
              email: Redacted.make(fields.email),
              username: Redacted.make(fields.username),
              password: Redacted.make(fields.password)
            })
          )
          .expect(submit)
          .toBeDisabled()
        for (const label of ["Name", "Email", "Username", "Password"]) {
          const input = HtmlLocator.label(label, { exact: true })
          scene.expect(input).toBeDisabled()
        }
        scene.expect(password).toHaveAttribute("type", "password")
        scene.expect(link).toBeAbsent()
        scene
          .resolve(SignUpEmail, SignUpOutcome.cases.Rejected.make({}))
          .expect(password)
          .toHaveAttribute("type", "password")
          .expect(link)
          .toHaveAttribute("href", "/auth/sign-in")
          .expect(alert)
          .toHaveText("Could not confirm sign-up.")
          .expect(submit)
          .toBeDisabled(false)
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("starts masked and changes the toggle label without commands or events", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SignUp, {})
        const show = HtmlLocator.role("button", { name: /^Show password$/u })
        const hide = HtmlLocator.role("button", { name: /^Hide password$/u })
        scene
          .expectMount(meter, meterMount())
          .expect(show)
          .toExist()
          .expect(hide)
          .toBeAbsent()
          .fire(show, "click", {})
          .expectExact()
          .expect(hide)
          .toExist()
          .expect(show)
          .toBeAbsent()
          .fire(hide, "click", {})
          .expectExact()
          .expect(show)
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("hides an omitted footer, renders null as inert text, and links an app destination", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const link = HtmlLocator.role("link", { name: /^Sign In$/u })
        const footer = Locator.text("Already have an account?", {
          exact: false
        })
        const plainScene = yield* HtmlScene.make(SignUp, {})
        plainScene
          .expectMount(meter, meterMount())
          .expect(footer)
          .toBeAbsent()
          .expect(link)
          .toBeAbsent()
        plainScene.expect(Locator.text("OR", { exact: true })).toBeAbsent()
        for (const name of [
          "Continue with Magic Link",
          "Continue with Email Code",
          "Continue with GitHub"
        ]) {
          plainScene.expect(HtmlLocator.role("button", { name })).toBeAbsent()
        }
        const previewScene = yield* HtmlScene.make(SignUp, { signInHref: null })
        previewScene
          .expectMount(meter, meterMount())
          .expect(footer)
          .toExist()
          .expect(link)
          .toBeAbsent()
          .expect(HtmlLocator.role("button", { name: /^Sign In$/u }))
          .toBeAbsent()
          .expectExact()
        expect(previewScene.current.emitted).toStrictEqual([])
        const linkedScene = yield* HtmlScene.make(SignUp, {
          signInHref: "/auth/sign-in"
        })
        linkedScene
          .expectMount(meter, meterMount())
          .expect(link)
          .toExist()
          .expectExact()
        expect(linkedScene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("shows an accessible error for an overlength password without dispatch or acceptance", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SignUp, {})
        const fields = {
          name: "Synthetic name",
          email: "synthetic@example.test",
          username: "synthetic.user",
          password: "x".repeat(129)
        }
        scene
          .expectMount(meter, meterMount())
          .fire(HtmlLocator.role("form", { name: "Sign Up" }), "submit", {
            fields,
            entries: Object.entries(fields)
          })
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Must be at most 128 characters")
          .expect(HtmlLocator.role("button", { name: "Sign Up" }))
          .toBeDisabled(false)
        const password = HtmlLocator.label("Password", { exact: true })
        scene
          .expect(password)
          .toHaveAttribute("aria-invalid", "true")
          .fire(password, "input", { value: "x".repeat(128) })
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toBeAbsent()
          .expect(password)
          .toHaveAttribute("aria-invalid", false)
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each(["legacy", "detailed"] as const)(
  "submits only redacted email registration fields and handles %s feedback",
  (mode) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const settings = AuthSettings.layer({
            authClient: createAuthClient({ baseURL: "http://127.0.0.1:9" }),
            emailAndPassword: { strengthMeter: mode === "detailed" },
            localization: {
              auth: {
                passwordStrength: "Fortaleza",
                passwordWeak: "Débil",
                passwordCompromised: "Usa una contraseña diferente."
              }
            }
          })

          const bind = {
            detailed: () =>
              signUpWithEmailFromSettings.pipe(
                Effect.provide(
                  SignUpWithEmailDetailed.toLayer(() => Effect.never)
                )
              ),
            legacy: () =>
              signUpWithEmailFromSettings.pipe(
                Effect.provide(SignUpEmailDetailed.toLayer(() => Effect.never))
              )
          }
          const binding = yield* bind[mode]().pipe(Effect.provide(settings))
          expect(binding.mode).toBe(mode)
          const scene = yield* Match.value(binding).pipe(
            Match.discriminatorsExhaustive("mode")({
              legacy: ({ component }) => HtmlScene.make(component, {}),
              detailed: ({ component }) => HtmlScene.make(component, {})
            })
          )
          const form = HtmlLocator.role("form", { name: "Sign Up" })
          const password = HtmlLocator.label("Password", { exact: true })
          const submit = HtmlLocator.role("button", { name: "Sign Up" })
          const alert = HtmlLocator.role("alert")
          scene.expect(Locator.attr("name", "username")).toBeAbsent()
          scene
            .expect(HtmlLocator.role("link", { name: "Sign In" }))
            .toBeAbsent()
          for (const label of ["Name", "Email", "Password"]) {
            scene.expect(HtmlLocator.label(label, { exact: true })).toExist()
          }
          if (mode === "detailed") {
            scene.expect(meter).toHaveAttribute("hidden", "")
            scene.expectMount(meter, meterMount("Fortaleza", "Débil"))
          } else {
            scene.expect(meter).toBeAbsent()
          }
          scene.expectExact()

          const fields = {
            name: "Synthetic name",
            email: "synthetic@example.test",
            password: " synthetic-password "
          }
          const submitEvent = {
            fields: { ...fields, username: "not-part-of-the-contract" },
            entries: Object.entries(fields)
          }
          const args = {
            name: Redacted.make(fields.name),
            email: Redacted.make(fields.email),
            password: Redacted.make(fields.password)
          }
          scene.fire(form, "submit", submitEvent).expect(submit).toBeDisabled()

          if (mode === "detailed") {
            scene
              .expectExact(SignUpWithEmailDetailed.make(args))
              .resolve(
                SignUpWithEmailDetailed,
                SignUpEmailDetailedOutcome.cases.PasswordCompromised.make({})
              )
              .expect(alert)
              .toHaveText("Usa una contraseña diferente.")
              .expect(password)
              .toHaveAttribute("aria-invalid", "true")
              .fire(password, "input", { value: fields.password })
              .expectExact()
              .expect(alert)
              .toBeAbsent()
          } else {
            scene
              .expectExact(SignUpWithEmail.make(args))
              .resolve(
                SignUpWithEmail,
                SignUpOutcome.cases.Unconfirmed.make({})
              )
              .expect(alert)
              .toHaveText("Could not confirm sign-up.")
          }

          scene.expect(submit).toBeDisabled(false)
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
)
