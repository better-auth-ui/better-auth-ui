import { RequestPasswordReset } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  ForgotPassword,
  ForgotPasswordEvent
} from "./components/auth/forgot-password"

const form = HtmlLocator.role("form", { name: "Password recovery by link" })
const email = HtmlLocator.label("Email", { exact: true })
const password = HtmlLocator.label("New password", { exact: true })
const submit = HtmlLocator.role("button", { name: /^Send Reset Link$/u })
const signIn = HtmlLocator.role("button", { name: /^Sign In$/u })
const differentEmail = HtmlLocator.role("button", {
  name: /^Use a different email$/u
})
const status = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")

const address = "fixture@example.test"
const submitted = (value: string) => ({
  fields: { email: value },
  entries: Object.entries({ email: value })
})

it("shows busy, failure and private acknowledgement without a confirmation field", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ForgotPassword, {})
        scene
          .expectExact()
          .expect(email)
          .toHaveAttribute("autocomplete", "email")
          .expect(password)
          .toBeAbsent()
          .fire(form, "submit", submitted("not-an-email"))
          .expectExact()
          .expect(email)
          .toHaveAttribute("aria-invalid", "true")
          .fire(email, "input", { value: address })
          .expectExact()
          .fire(form, "submit", submitted(address))
          .expectExact(
            RequestPasswordReset.make({ email: Redacted.make(address) })
          )
          .expect(form)
          .toHaveAttribute("aria-busy", "true")
          .expect(email)
          .toBeDisabled()
          .expect(submit)
          .toBeDisabled()
          .expect(signIn)
          .toBeDisabled()
          .resolve(RequestPasswordReset, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm the reset link request.")
          .fire(form, "submit", submitted(address))
          .expectExact(
            RequestPasswordReset.make({ email: Redacted.make(address) })
          )
          .resolve(RequestPasswordReset, "acknowledged")
          .expect(status)
          .toHaveText(
            "If the address is eligible, check your email for a reset link."
          )
          .expect(form)
          .toBeAbsent()
          .expect(email)
          .toBeAbsent()
          .expect(password)
          .toBeAbsent()
          .expect(differentEmail)
          .toHaveAttribute("type", "button")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(signIn, "click", {})
          .emitted(ForgotPasswordEvent.SignInRequested())
          .expectExact()
        scene
          .fire(differentEmail, "click", {})
          .expectExact()
          .expect(email)
          .toHaveAttribute("type", "email")
      })
    )
  ))
