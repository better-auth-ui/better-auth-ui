import {
  AuthSettings,
  phoneNumberPlugin,
  RequestPhoneNumberPasswordReset,
  ResetPhoneNumberPassword
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { MessageLog } from "effect/ui"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import { expect, it, vi } from "vitest"
import {
  forgotPhoneNumberPasswordFromSettings,
  ForgotPhoneNumberPasswordEvent
} from "./components/auth/phone-number/forgot-phone-number-password"
import {
  resetPhoneNumberPasswordFromSettings,
  ResetPhoneNumberPasswordEvent,
  ResetPhoneNumberPasswordMessage
} from "./components/auth/phone-number/reset-phone-number-password"
import { phonePasswordContinuation } from "./components/auth/phone-number/phone-password-continuation"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const settings = AuthSettings.layer({
  authClient,
  plugins: [
    phoneNumberPlugin({ passwordReset: true, otpLength: 4, countries: ["US"] })
  ]
})
const form = Locator.tag("form")
const phone = Locator.attr("name", "phoneNumber")
const phoneNumber = Redacted.make("+12025550123")
const otp = "0195"
const password = "fixture-password"
const submit = (fields: globalThis.Record<string, string> = {}) => ({
  fields,
  entries: Object.entries(fields)
})

it("offers neither component without recovery enabled", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      expect(Option.isNone(yield* forgotPhoneNumberPasswordFromSettings)).toBe(
        true
      )
      expect(Option.isNone(yield* resetPhoneNumberPasswordFromSettings)).toBe(
        true
      )
    }).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient,
          plugins: [phoneNumberPlugin({ passwordReset: false })]
        })
      )
    )
  ))

it("only continues after acknowledgement with a normalized number; pending requests cannot repeat", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(
          Option.getOrThrow(yield* forgotPhoneNumberPasswordFromSettings),
          { signInHref: "/auth/mobile" }
        )
        const request = RequestPhoneNumberPasswordReset.make({ phoneNumber })
        scene
          .expect(Locator.attr("href", "/auth/mobile"))
          .toExist()
          .fire(form, "submit", submit())
          .expectExact()
          .fire(phone, "input", { value: "2025550123" })
          .fire(form, "submit", submit())
          .keepPending(RequestPhoneNumberPasswordReset)
          .fire(form, "submit", submit())
          .expectExact(request)
          .resolve(RequestPhoneNumberPasswordReset, "unconfirmed")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(form, "submit", submit())
          .expectExact(request)
          .resolve(RequestPhoneNumberPasswordReset, "acknowledged")
          .emitted(
            ForgotPhoneNumberPasswordEvent.RequestAcknowledged({ phoneNumber })
          )
          .expect(form)
          .toBeAbsent()
      })
    ).pipe(Effect.provide(settings))
  ))

it.each([false, true])(
  "validates code and password, retries without authentication (stored=%s)",
  (stored) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(
            Option.getOrThrow(yield* resetPhoneNumberPasswordFromSettings),
            stored ? { phoneNumber } : {}
          )
          const {
            passwordStrength,
            passwordWeak,
            passwordFair,
            passwordGood,
            passwordStrong
          } = (yield* AuthSettings).localization.auth
          scene.expectMount(
            ObservePasswordStrength({
              minLength: 8,
              copy: {
                passwordStrength,
                passwordWeak,
                passwordFair,
                passwordGood,
                passwordStrong
              }
            })
          )
          if (stored) scene.expect(phone).toBeAbsent()
          else
            scene
              .fire(form, "submit", submit({ otp, password }))
              .expectExact()
              .fire(phone, "input", { value: "2025550123" })
          for (const fields of [
            { otp: "123", password },
            { otp: "xyz1", password },
            { otp, password: "short" },
            { otp, password: "a".repeat(129) }
          ])
            scene.fire(form, "submit", submit(fields)).expectExact()
          const reset = ResetPhoneNumberPassword.make({
            phoneNumber,
            otp: Redacted.make(otp),
            newPassword: Redacted.make(password)
          })
          scene
            .fire(form, "submit", submit({ otp, password }))
            .keepPending(ResetPhoneNumberPassword)
            .fire(form, "submit", submit({ otp, password }))
            .expectExact(reset)
            .resolve(ResetPhoneNumberPassword, "unconfirmed")
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(form, "submit", submit({ otp, password }))
            .expectExact(reset)
            .resolve(ResetPhoneNumberPassword, "reset")
            .emitted(ResetPhoneNumberPasswordEvent.PasswordReset())
            .expect(form)
            .toBeAbsent()
        })
      ).pipe(Effect.provide(settings))
    )
)

it("keeps phone, OTP and password out of encoded reset history", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* TestHost.mount(
          Option.getOrThrow(yield* resetPhoneNumberPasswordFromSettings),
          { phoneNumber }
        )
        root.send(
          ResetPhoneNumberPasswordMessage.SubmittedReset({
            otp: Redacted.make(otp),
            password: Redacted.make(password),
            confirmation: Redacted.make(password)
          })
        )
        yield* TestHost.settle
        expect(root.emitted).toStrictEqual([
          ResetPhoneNumberPasswordEvent.PasswordReset()
        ])
        const encoder = MessageLog.makeEncoder()
        const encoded = JSON.stringify(
          root.log().map((item) => encoder.encode(item))
        )
        expect(encoded).toContain("~redacted")
        for (const secret of [
          Redacted.value(phoneNumber),
          JSON.stringify(otp),
          password
        ])
          expect(encoded).not.toContain(secret)
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(settings),
      Effect.provide(
        ResetPhoneNumberPassword.toLayer(() => Effect.succeed("reset"))
      )
    )
  ))

it("isolates continuation by reset route, rejects malformed storage, and tolerates denied access", () => {
  const values = new Map<string, string>()
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  })
  try {
    const first = phonePasswordContinuation("/auth/reset-phone"),
      other = phonePasswordContinuation("/other/reset-phone")
    first.remember(phoneNumber)
    expect(first.read()).toStrictEqual(phoneNumber)
    expect(other.read()).toBeUndefined()
    other.remember(phoneNumber)
    first.clear()
    expect(first.read()).toBeUndefined()
    expect(other.read()).toStrictEqual(phoneNumber)
    for (const key of values.keys()) values.set(key, "not a number")
    expect(other.read()).toBeUndefined()
    expect(values.size).toBe(0)
    vi.stubGlobal("sessionStorage", undefined)
    first.remember(phoneNumber)
    first.clear()
    expect(first.read()).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})
