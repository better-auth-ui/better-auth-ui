import {
  SendVerificationOtp,
  VerifyEmailOtp as VerifyCommand
} from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import { VerifyEmailOtp } from "./components/auth/verify-email-otp"

it("prompts for the code only after acknowledgement and announces pending and failure", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(VerifyEmailOtp, {})
        const form = HtmlLocator.role("form", { name: "Verify your email" })
        const status = HtmlLocator.role("status")
        const alert = HtmlLocator.role("alert")
        const field = HtmlLocator.label("Verification code", { exact: true })
        const send = HtmlLocator.role("button", { name: "Send Code" })
        const resend = HtmlLocator.role("button", { name: "Resend Code" })
        const verify = HtmlLocator.role("button", { name: "Verify Code" })
        scene.expectExact().expect(field).toBeAbsent()
        scene
          .fire(send, "click", {})
          .expectExact(SendVerificationOtp)
          .expect(status)
          .toHaveText("Requesting a code…")
          .expect(send)
          .toBeDisabled()
          .resolve(SendVerificationOtp, "acknowledged")
          .expect(field)
          .toHaveAttribute("autocomplete", "one-time-code")
          .expect(field)
          .toHaveAttribute("inputmode", "numeric")
        const code = "012345"
        scene
          .fire(field, "input", { value: code })
          .expectExact()
          .fire(form, "submit", { fields: { code }, entries: [["code", code]] })
          .expectExact(VerifyCommand.make({ code: Redacted.make(code) }))
          .expect(form)
          .toHaveAttribute("aria-busy", "true")
          .expect(verify)
          .toBeDisabled()
          .expect(resend)
          .toBeDisabled()
          .resolve(VerifyCommand, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm email verification.")
          .expect(field)
          .toHaveAttribute("aria-invalid", "true")
          .fire(field, "input", { value: "012346" })
          .expectExact()
          .expect(alert)
          .toHaveText("")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
