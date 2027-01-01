import {
  AuthSettings,
  emailOtpPlugin,
  RequestEntryEmailOtp,
  SendVerificationOtp,
  VerifyEmailOtp as VerifyOwner,
  VerifySignUpEmailOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { OTPField } from "effect/ui/kit"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { it, expect, vi } from "vitest"
import {
  verifyEmailOtpFromSettings,
  verifyEmailContinuation,
  VerifyEmailOtpMessage,
  VerifyEmailOtpEvent
} from "./components/auth/email-otp/verify-email-otp"

import { accountVerifyEmailOtpFromSettings } from "./components/auth/verify-email-otp"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const plugin = emailOtpPlugin({
  emailVerification: true,
  otpLength: 4,
  localization: { sendCode: "Request passcode", codeSentTo: "Sent: {{email}}" }
})
const configured = verifyEmailOtpFromSettings.pipe(
  Effect.provide(AuthSettings.layer({ authClient, plugins: [plugin] })),
  Effect.map(Option.getOrThrow)
)
const email = Redacted.make("person@example.test")
const code = Redacted.make("0192")
const request = RequestEntryEmailOtp.make({
  email,
  purpose: "email-verification"
})
const verify = VerifySignUpEmailOtp.make({ email, code })
const form = Locator.tag("form")
const button = (name: string) => HtmlLocator.role("button", { name })
const submit = { fields: {}, entries: [] }
const entered = { value: code, reason: "input-paste" } as const

it("omits the component for absent and disabled plugins", () => {
  for (const plugins of [[], [emailOtpPlugin({ emailVerification: false })]]) {
    expect(
      Effect.runSync(
        verifyEmailOtpFromSettings.pipe(
          Effect.provide(AuthSettings.layer({ authClient, plugins }))
        )
      )
    ).toStrictEqual(Option.none())
  }
})

it("validates, normalizes, guards pending commands and emits only address verification", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(yield* configured, {})
        const field = Locator.attr("name", "email")
        scene
          .expect(button("Request passcode"))
          .toExist()
          .fire(field, "input", { value: "bad" })
          .fire(form, "submit", submit)
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toExist()
        scene
          .fire(field, "input", { value: " Person@EXAMPLE.test " })
          .fire(form, "submit", submit)
          .keepPending(RequestEntryEmailOtp)
          .fire(form, "submit", submit)
          .expectExact(request)
          .resolve(RequestEntryEmailOtp, "unconfirmed")
          .expect(field)
          .toExist()
        scene
          .fire(form, "submit", submit)
          .resolve(RequestEntryEmailOtp, "acknowledged")
          .emitted(VerifyEmailOtpEvent.RequestAcknowledged({ email }))
          .expect(Locator.text("Sent: person@example.test"))
          .toExist()
          .expect(button("Verify code"))
          .toBeDisabled()
        scene
          .fire(form, "submit", submit)
          .expectExact()
          .expect(Locator.text("Enter the 4-digit code"))
          .toExist()
        scene
          .childEmit(OTPField, { _tag: "Updated", ...entered })
          .childEmit(OTPField, { _tag: "Completed", ...entered })
          .keepPending(VerifySignUpEmailOtp)
          .fire(form, "submit", submit)
          .expectExact(verify)
          .resolve(VerifySignUpEmailOtp, "unconfirmed")
          .expect(button("Verify code"))
          .toBeDisabled()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .childEmit(OTPField, { _tag: "Completed", ...entered })
          .expectExact(verify)
          .resolve(VerifySignUpEmailOtp, "verified")
          .emitted(VerifyEmailOtpEvent.Verified())
          .expect(form)
          .toBeAbsent()
      })
    )
  ))

it("restores only the scoped address, never a delivery assumption", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const values = new Map<string, string>()
        vi.stubGlobal("sessionStorage", {
          setItem: (key: string, value: string) => values.set(key, value),
          getItem: (key: string) => values.get(key) ?? null,
          removeItem: (key: string) => values.delete(key)
        })
        try {
          const pending = verifyEmailContinuation("/auth/verify-email")
          pending.remember(email)
          expect(
            verifyEmailContinuation("/other/verify-email").read()
          ).toBeUndefined()
          const scene = yield* HtmlScene.make(yield* configured, {
            pendingEmail: pending.read(),
            className: "verify-card"
          })
          scene
            .expect(Locator.attr("name", "email"))
            .toHaveValue(Redacted.value(email))
            .expect(button("Request passcode"))
            .toExist()
            .fire(form, "submit", submit)
            .expectExact(request)
            .resolve(RequestEntryEmailOtp, "acknowledged")
            .emitted(VerifyEmailOtpEvent.RequestAcknowledged({ email }))
            .expect(button("Resend in 60s"))
            .toBeDisabled()
          for (let i = 0; i < 60; i++)
            scene.subscription(
              "cooldown",
              VerifyEmailOtpMessage.TickedCooldown()
            )
          scene
            .click(button("Resend"))
            .expectExact(request)
            .resolve(RequestEntryEmailOtp, "acknowledged")
            .emitted(VerifyEmailOtpEvent.RequestAcknowledged({ email }))
            .expect(button("Resend in 60s"))
            .toBeDisabled()
          pending.clear()
          expect(pending.read()).toBeUndefined()
        } finally {
          vi.unstubAllGlobals()
        }
      })
    )
  ))

it("keeps six-digit validation and legacy labels without an enabled verification plugin", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        for (const plugins of [
          [],
          [emailOtpPlugin({ emailVerification: false, otpLength: 4 })]
        ]) {
          const owner = yield* accountVerifyEmailOtpFromSettings.pipe(
            Effect.provide(AuthSettings.layer({ authClient, plugins }))
          )
          const scene = yield* HtmlScene.make(owner, {})
          scene
            .click(button("Send Code"))
            .resolve(SendVerificationOtp, "acknowledged")
            .expect(HtmlLocator.label("Verification code", { exact: true }))
            .toHaveAttribute("pattern", "[0-9]{6}")
          scene
            .fire(form, "submit", {
              fields: { code: "0123" },
              entries: [["code", "0123"]]
            })
            .expectExact()
            .expect(HtmlLocator.role("alert"))
            .toHaveText("Enter a six-digit code.")
          scene
            .fire(form, "submit", {
              fields: { code: "012345" },
              entries: [["code", "012345"]]
            })
            .expectExact(VerifyOwner.make({ code: Redacted.make("012345") }))
            .resolve(VerifyOwner, "unconfirmed")
          expect(scene.current.emitted).toStrictEqual([])
        }
      })
    )
  ))
it("uses configured owner labels and length for validation without changing verification commands", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const component = yield* accountVerifyEmailOtpFromSettings
        const scene = yield* HtmlScene.make(component, {})
        const ownerForm = HtmlLocator.role("form", {
          name: "Confirma tu correo"
        })
        const send = button("Solicitar código")
        scene
          .expect(ownerForm)
          .toExist()
          .click(send)
          .expectExact(SendVerificationOtp)
          .resolve(SendVerificationOtp, "acknowledged")
          .expect(HtmlLocator.label("Clave", { exact: true }))
          .toHaveAttribute("pattern", "[0-9]{4}")
          .expect(button("Reenviar"))
          .toExist()
          .expect(button("Comprobar"))
          .toExist()
        for (const value of ["012345", "01a2"]) {
          scene
            .fire(ownerForm, "submit", {
              fields: { code: value },
              entries: [["code", value]]
            })
            .expectExact()
            .expect(HtmlLocator.role("alert"))
            .toHaveText("Deben ser 4 dígitos")
        }
        const value = "0192"
        scene
          .fire(ownerForm, "submit", {
            fields: { code: value },
            entries: [["code", value]]
          })
          .expectExact(VerifyOwner.make({ code: Redacted.make(value) }))
          .resolve(VerifyOwner, "unconfirmed")
          .expect(HtmlLocator.role("alert"))
          .toHaveText("No confirmado")
        expect(scene.current.emitted).toStrictEqual([])
      })
    ).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient,
          plugins: [
            emailOtpPlugin({
              otpLength: 4,
              emailVerification: true,
              localization: {
                sendCode: "Solicitar código",
                code: "Clave",
                verifyCode: "Comprobar",
                codeLengthMismatch: "Deben ser {{length}} dígitos"
              }
            })
          ],
          localization: {
            auth: { verifyEmail: "Confirma tu correo", resend: "Reenviar" },
            errors: { generic: "No confirmado" }
          }
        })
      )
    )
  ))
