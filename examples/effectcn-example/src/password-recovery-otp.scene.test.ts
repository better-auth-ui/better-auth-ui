import {
  RequestPasswordResetOtp,
  ResetPasswordOtp
} from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  PasswordRecoveryOtp,
  PasswordRecoveryOtpEvent
} from "./components/auth/password-recovery-otp"

const form = HtmlLocator.role("form", { name: "Password recovery" })
const email = HtmlLocator.label("Email", { exact: true })
const code = HtmlLocator.label("Recovery code", { exact: true })
const password = HtmlLocator.label("New password", { exact: true })
const show = HtmlLocator.role("button", { name: /^Show password$/u })
const hide = HtmlLocator.role("button", { name: /^Hide password$/u })
const send = HtmlLocator.role("button", { name: /^Send Code$/u })
const reset = HtmlLocator.role("button", { name: /^Reset Password$/u })
const startOver = HtmlLocator.role("button", {
  name: /^Request another code$/u
})
const link = HtmlLocator.role("link", { name: /^Sign In$/u })
const status = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")

const address = "recovery@example.test"
const digits = "012345"
const next = " synthetic new password "
const fields = { email: address, code: digits, password: next }

const submitted = (input: globalThis.Record<string, string>) => ({
  fields: input,
  entries: Object.entries(input)
})

it("renders request, confirmation, pending and completion with no implicit actions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(PasswordRecoveryOtp, {
          signInHref: "/auth/sign-in"
        })
        scene.expectExact().expect(code).toBeAbsent()
        scene
          .expect(password)
          .toBeAbsent()
          .expect(link)
          .toHaveAttribute("href", "/auth/sign-in")
        scene
          .fire(form, "submit", submitted({ email: address }))
          .expectExact(
            RequestPasswordResetOtp.make({ email: Redacted.make(address) })
          )
          .expect(send)
          .toBeDisabled()
          .expect(email)
          .toBeDisabled()
          .expect(link)
          .toBeAbsent()
          .resolve(RequestPasswordResetOtp, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm the code request.")
          .expect(code)
          .toBeAbsent()
          .fire(form, "submit", submitted({ email: address }))
          .resolve(RequestPasswordResetOtp, "acknowledged")
          .expect(status)
          .toHaveText("If a code was sent, enter it below.")
          .expect(code)
          .toHaveAttribute("inputmode", "numeric")
          .expect(code)
          .toHaveAttribute("autocomplete", "one-time-code")
          .fire(code, "input", { value: digits })
          .expectExact()
          .expect(password)
          .toHaveAttribute("type", "password")
          .fire(show, "click", {})
          .expect(password)
          .toHaveAttribute("type", "text")
          .expect(hide)
          .toHaveAttribute("aria-label", "Hide password")
          .fire(form, "submit", submitted(fields))
          .expectExact(
            ResetPasswordOtp.make({
              email: Redacted.make(address),
              code: Redacted.make(digits),
              password: Redacted.make(next)
            })
          )
          .expect(password)
          .toHaveAttribute("type", "password")
          .expect(reset)
          .toBeDisabled()
          .expect(startOver)
          .toBeDisabled()
          .expect(link)
          .toBeAbsent()
          .resolve(ResetPasswordOtp, "reset")
          .emitted(PasswordRecoveryOtpEvent.PasswordReset())
          .expect(status)
          .toHaveText("Password reset. Sign in with your new password.")
          .expect(email)
          .toBeAbsent()
          .expect(code)
          .toBeAbsent()
          .expect(password)
          .toBeAbsent()
          .expect(reset)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("generic confirmation failure offers a deliberate return without resending", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(PasswordRecoveryOtp, {
          signInHref: "/auth/sign-in"
        })
        const edited = "edited@example.test"
        scene
          .fire(form, "submit", submitted({ email: address }))
          .resolve(RequestPasswordResetOtp, "acknowledged")
          .fire(form, "submit", submitted({ ...fields, code: "12" }))
          .expectExact()
          .expect(code)
          .toHaveAttribute("aria-invalid", "true")
          .fire(code, "input", { value: digits })
          .expect(alert)
          .toHaveText("")
          .fire(email, "input", { value: edited })
          .expectExact()
          .fire(form, "submit", submitted({ ...fields, email: edited }))
          .expectExact(
            ResetPasswordOtp.make({
              email: Redacted.make(edited),
              code: Redacted.make(digits),
              password: Redacted.make(next)
            })
          )
          .resolve(ResetPasswordOtp, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm password reset.")
          .expect(link)
          .toHaveAttribute("href", "/auth/sign-in")
          .fire(startOver, "click", {})
          .expectExact()
          .expect(code)
          .toBeAbsent()
          .expect(password)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
