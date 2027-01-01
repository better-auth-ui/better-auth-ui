import {
  AuthSettings,
  emailOtpPlugin,
  RequestPasswordResetOtp,
  ResetPasswordOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { OTPField } from "effect/ui/kit"
import { MessageLog } from "effect/ui"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { emailRecoveryContinuation } from "./components/auth/email-otp/email-recovery-continuation"
import { it, expect, vi } from "vitest"
import {
  forgotPasswordOtpFromSettings,
  ForgotPasswordOtpEvent
} from "./components/auth/email-otp/forgot-password-otp"
import {
  resetPasswordOtpFromSettings,
  ResetPasswordOtpEvent,
  ResetPasswordOtpMessage
} from "./components/auth/email-otp/reset-password-otp"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const enabled = AuthSettings.layer({
  authClient,
  emailAndPassword: { strengthMeter: false },
  plugins: [
    emailOtpPlugin({
      passwordReset: true,
      otpLength: 4,
      localization: { sendCode: "Request digits" }
    })
  ]
})
const email = Redacted.make("recovery@example.test")
const code = Redacted.make("0981")
const password = Redacted.make("synthetic example")
const submit = (fields: Record<string, string>) => ({
  fields,
  entries: Object.entries(fields)
})
it("keeps acknowledged addresses tab- and route-scoped, clears on success and tolerates blocked storage", () => {
  const values = new Map<string, string>()
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  })
  try {
    const pending = emailRecoveryContinuation("/recover")
    pending.remember(email)
    expect(emailRecoveryContinuation("/recover").read()).toStrictEqual(email)
    expect(emailRecoveryContinuation("/other").read()).toBeUndefined()
    pending.clear()
    expect(pending.read()).toBeUndefined()
    vi.stubGlobal("sessionStorage", undefined)
    pending.remember(email)
    expect(pending.read()).toBeUndefined()
    pending.clear()
  } finally {
    vi.unstubAllGlobals()
  }
})
const form = Locator.tag("form")
const alert = HtmlLocator.role("alert")

it("requires a registered password reset plugin for both views", () => {
  for (const plugins of [[], [emailOtpPlugin({ passwordReset: false })]]) {
    const layer = AuthSettings.layer({ authClient, plugins })
    expect(
      Effect.runSync(forgotPasswordOtpFromSettings.pipe(Effect.provide(layer)))
    ).toStrictEqual(Option.none())
    expect(
      Effect.runSync(resetPasswordOtpFromSettings.pipe(Effect.provide(layer)))
    ).toStrictEqual(Option.none())
  }
})

it("only acknowledges a successful request and carries a private address between separate forms", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const forgot = yield* HtmlScene.make(
          Option.getOrThrow(yield* forgotPasswordOtpFromSettings),
          { signInHref: "/sign-in" }
        )
        forgot
          .expect(HtmlLocator.role("button", { name: "Request digits" }))
          .toExist()
          .fire(form, "submit", submit({ email: "invalid" }))
          .expectExact()
          .expect(alert)
          .toExist()
        const fields = { email: " Recovery@example.test " }
        forgot
          .fire(form, "submit", submit(fields))
          .expectExact(RequestPasswordResetOtp.make({ email }))
          .resolve(RequestPasswordResetOtp, "unconfirmed")
          .expect(alert)
          .toExist()
        expect(forgot.current.emitted).toStrictEqual([])
        forgot
          .fire(form, "submit", submit(fields))
          .resolve(RequestPasswordResetOtp, "acknowledged")
          .emitted(ForgotPasswordOtpEvent.RequestAcknowledged({ email }))
          .expect(form)
          .toBeAbsent()
        const reset = yield* HtmlScene.make(
          Option.getOrThrow(yield* resetPasswordOtpFromSettings),
          { email }
        )
        reset
          .expect(Locator.attr("name", "email"))
          .toBeAbsent()
          .expect(Locator.text("We sent a code to recovery@example.test"))
          .toExist()
        const input = { otp: "123", password: Redacted.value(password) }
        reset
          .fire(form, "submit", submit(input))
          .expectExact()
          .expect(alert)
          .toHaveText("Enter the 4-digit code")
        reset
          .childEmit(OTPField, {
            _tag: "Updated",
            value: code,
            reason: "input-paste"
          })
          .fire(form, "submit", submit(input))
          .expectExact(ResetPasswordOtp.make({ email, code, password }))
          .resolve(ResetPasswordOtp, "unconfirmed")
          .expect(alert)
          .toExist()
        expect(reset.current.emitted).toStrictEqual([])
        reset
          .childEmit(OTPField, {
            _tag: "Updated",
            value: code,
            reason: "input-paste"
          })
          .fire(form, "submit", submit(input))
          .resolve(ResetPasswordOtp, "reset")
          .emitted(ResetPasswordOtpEvent.PasswordReset())
          .expect(form)
          .toBeAbsent()
      })
    ).pipe(Effect.provide(enabled))
  ))

it("supports manual address entry and redacts submitted data from history", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const component = Option.getOrThrow(yield* resetPasswordOtpFromSettings)
        const scene = yield* HtmlScene.make(component, {})
        scene.expect(Locator.attr("name", "email")).toExist()
        const root = yield* TestHost.mount(component, {})
        root.send(
          ResetPasswordOtpMessage.SubmittedReset({
            email,
            otp: code,
            password,
            confirmation: password
          })
        )
        yield* TestHost.settle
        expect(root.emitted).toStrictEqual([
          ResetPasswordOtpEvent.PasswordReset()
        ])
        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          root.log().map((entry) => encoder.encode(entry))
        )
        expect(history).toContain("~redacted")
        for (const value of [email, code, password])
          expect(history).not.toContain(Redacted.value(value))
      })
    ).pipe(
      Effect.provide(enabled),
      Effect.provide(TestHost.layer()),
      Effect.provide(ResetPasswordOtp.toLayer(() => Effect.succeed("reset")))
    )
  ))
