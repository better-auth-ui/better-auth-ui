import {
  AuthSettings,
  phoneNumberPlugin,
  SendPhoneNumberOtp,
  SignInPhoneNumber,
  VerifyPhoneNumberOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { MessageLog } from "effect/ui"
import { OTPField } from "effect/ui/kit"
import { createPhoneNumberValue } from "@better-auth-ui/core/plugins/phone-number"
import { expect, it } from "vitest"
import {
  phoneNumberSignInFromSettings,
  PhoneNumberSignInEvent,
  PhoneNumberSignInMessage
} from "./components/auth/phone-number/phone-number-sign-in"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const plugin = phoneNumberPlugin({
  countries: ["US"],
  otpLength: 4,
  localization: { sendCode: "Request passcode", phoneCode: "Mobile code" }
})
const configured = phoneNumberSignInFromSettings.pipe(
  Effect.provide(AuthSettings.layer({ authClient, plugins: [plugin] })),
  Effect.map(Option.getOrThrow)
)
const phone = Locator.attr("name", "phoneNumber")
const form = Locator.tag("form")
const submit = { fields: {}, entries: [] }
const number = "2025550123"
const phoneNumber = Redacted.make(`+1${number}`)
const otp = "0195"
const codeSubmit = (code: string) => ({
  fields: { otp: code },
  entries: [["otp", code]] as [string, string][]
})
const button = (name: string) => HtmlLocator.role("button", { name })

it("does not offer code sign-in without an enabled plugin", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      for (const plugins of [
        [],
        [phoneNumberPlugin({ signIn: false, passwordSignIn: false })]
      ]) {
        const result = yield* phoneNumberSignInFromSettings.pipe(
          Effect.provide(AuthSettings.layer({ authClient, plugins }))
        )
        expect(Option.isNone(result)).toBe(true)
      }
    })
  ))

it("retries unconfirmed sends and verifications, guards duplicates and emits only a confirmed login", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(yield* configured, {})
        scene
          .expect(button("Request passcode"))
          .toExist()
          .fire(form, "submit", submit)
          .expectExact()
          .fire(phone, "input", { value: number })
          .fire(form, "submit", submit)
          .expectExact(SendPhoneNumberOtp.make({ phoneNumber }))
          .resolve(SendPhoneNumberOtp, "unavailable")
          .expect(phone)
          .toExist()
        scene
          .fire(form, "submit", submit)
          .keepPending(SendPhoneNumberOtp)
          .fire(form, "submit", submit)
          .expectExact(SendPhoneNumberOtp.make({ phoneNumber }))
          .resolve(SendPhoneNumberOtp, "acknowledged")
          .expect(Locator.text("Mobile code"))
          .toExist()
        scene
          .fire(form, "submit", codeSubmit("a123"))
          .expectExact()
          .expect(Locator.text("Enter the 4-digit code"))
          .toExist()
        const verify = VerifyPhoneNumberOtp.make({
          phoneNumber,
          code: Redacted.make(otp),
          intent: "sign-in"
        })
        for (const outcome of [
          "verified",
          "rejected",
          "unavailable"
        ] as const) {
          scene
            .fire(form, "submit", codeSubmit(otp))
            .keepPending(VerifyPhoneNumberOtp)
            .fire(form, "submit", codeSubmit(otp))
            .expectExact(verify)
            .resolve(VerifyPhoneNumberOtp, outcome)
          expect(scene.current.emitted).toStrictEqual([])
        }
        const entered = {
          value: Redacted.make(otp),
          reason: "input-paste"
        } as const
        scene
          .childEmit(OTPField, { _tag: "Updated", ...entered })
          .expect(button("Verify code"))
          .toBeDisabled(false)
          .childEmit(OTPField, { _tag: "Completed", ...entered })
          .expectExact(verify)
          .resolve(VerifyPhoneNumberOtp, "signed-in")
          .emitted(PhoneNumberSignInEvent.SignedIn())
          .expect(form)
          .toBeAbsent()
      })
    )
  ))

it("keeps phone and code out of encoded model, messages and command history", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* TestHost.mount(yield* configured, {})
        const draft = createPhoneNumberValue(number, "US")
        root.send(
          PhoneNumberSignInMessage.EditedPhone({ draft: Redacted.make(draft) })
        )
        root.send(PhoneNumberSignInMessage.RequestedCode())
        yield* TestHost.settle
        const code = Redacted.make(otp)
        root.send(PhoneNumberSignInMessage.EditedCode({ code }))
        root.send(PhoneNumberSignInMessage.SubmittedCode({ code }))
        yield* TestHost.settle
        expect(root.emitted).toStrictEqual([PhoneNumberSignInEvent.SignedIn()])
        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          root.log().map((entry) => encoder.encode(entry))
        )
        expect(history).toContain("~redacted")
        expect(
          [number, draft.display, JSON.stringify(otp)].some((secret) =>
            history.includes(secret)
          )
        ).toBe(false)
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(
        SignInPhoneNumber.toLayer(() => Effect.die("Unexpected password login"))
      ),
      Effect.provide(
        SendPhoneNumberOtp.toLayer(() => Effect.succeed("acknowledged"))
      ),
      Effect.provide(
        VerifyPhoneNumberOtp.toLayer(() => Effect.succeed("signed-in"))
      )
    )
  ))

it("allows resend only after cooldown, restarts it on acknowledgement and changes back to the editable number", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(yield* configured, {})
        scene
          .fire(phone, "input", { value: number })
          .fire(form, "submit", submit)
          .resolve(SendPhoneNumberOtp, "acknowledged")
          .expect(button("Resend in 60s"))
          .toBeDisabled()
        for (let i = 0; i < 60; i++)
          scene.subscription(
            "cooldown",
            PhoneNumberSignInMessage.TickedCooldown()
          )
        scene
          .click(button("Resend"))
          .expectExact(SendPhoneNumberOtp.make({ phoneNumber }))
          .resolve(SendPhoneNumberOtp, "rejected")
          .click(button("Resend"))
          .resolve(SendPhoneNumberOtp, "acknowledged")
          .expect(button("Resend in 60s"))
          .toBeDisabled()
          .click(button("Use a different phone number"))
          .expect(phone)
          .toHaveValue("(202) 555-0123")
          .expect(button("Request passcode"))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
