import {
  AuthSettings,
  emailOtpPlugin,
  RequestEntryEmailOtp,
  SignInEmailOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { MessageLog } from "effect/ui"
import { OTPField } from "effect/ui/kit"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { it, expect } from "vitest"
import {
  emailOtpFromSettings,
  EmailOtpMessage,
  EmailOtpEvent
} from "./components/auth/email-otp/email-otp"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const plugin = emailOtpPlugin({
  otpLength: 4,
  localization: { sendCode: "Request passcode", codeSentTo: "Sent: {{email}}" }
})
const configured = emailOtpFromSettings.pipe(
  Effect.provide(AuthSettings.layer({ authClient, plugins: [plugin] })),
  Effect.map(Option.getOrThrow)
)
const email = Redacted.make("person@example.test")
const code = Redacted.make("0192")
const request = RequestEntryEmailOtp.make({ email, purpose: "sign-in" })
const verify = SignInEmailOtp.make({ email, code })
const form = Locator.tag("form")
const button = (name: string) => HtmlLocator.role("button", { name })
const submit = { fields: {}, entries: [] }
const entered = { value: code, reason: "input-paste" } as const

it("omits the component for absent and disabled plugins", () => {
  for (const plugins of [[], [emailOtpPlugin({ signIn: false })]]) {
    expect(
      Effect.runSync(
        emailOtpFromSettings.pipe(
          Effect.provide(AuthSettings.layer({ authClient, plugins }))
        )
      )
    ).toStrictEqual(Option.none())
  }
})

it("validates, normalizes, guards pending commands and emits only confirmed sign-in", () =>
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
          .keepPending(SignInEmailOtp)
          .fire(form, "submit", submit)
          .expectExact(verify)
          .resolve(SignInEmailOtp, "unconfirmed")
          .expect(button("Verify code"))
          .toBeDisabled()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .childEmit(OTPField, { _tag: "Completed", ...entered })
          .expectExact(verify)
          .resolve(SignInEmailOtp, "signedIn")
          .emitted(EmailOtpEvent.SignedIn())
          .expect(form)
          .toBeAbsent()
      })
    )
  ))

it("restarts cooldown on resend and returns to an editable address without a code", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(yield* configured, {
          socialPosition: "top",
          socialLayout: "grid",
          socialProviders: [{ name: "Provider", href: "/provider" }]
        })
        const field = Locator.attr("name", "email")
        const link = HtmlLocator.role("link", {
          name: "Continue with Provider"
        })
        scene
          .expect(link)
          .toExist()
          .fire(field, "input", { value: Redacted.value(email) })
          .fire(form, "submit", submit)
          .resolve(RequestEntryEmailOtp, "acknowledged")
          .expect(button("Resend in 60s"))
          .toBeDisabled()
          .expect(link)
          .toBeAbsent()
        for (let index = 0; index < 60; index++)
          scene.subscription("cooldown", EmailOtpMessage.TickedCooldown())
        scene
          .click(button("Resend"))
          .expectExact(request)
          .resolve(RequestEntryEmailOtp, "acknowledged")
          .expect(button("Resend in 60s"))
          .toBeDisabled()
          .click(button("Use a different email"))
          .expect(field)
          .toHaveValue(Redacted.value(email))
          .expect(link)
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("redacts email and code from encoded history", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* TestHost.mount(yield* configured, {})
        root.send(EmailOtpMessage.EditedEmail({ email }))
        root.send(EmailOtpMessage.RequestedCode())
        yield* TestHost.settle
        root.send(EmailOtpMessage.SubmittedCode({ code }))
        yield* TestHost.settle
        expect(root.emitted).toStrictEqual([EmailOtpEvent.SignedIn()])
        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          root.log().map((entry) => encoder.encode(entry))
        )
        expect(history).toContain("~redacted")
        expect(history).not.toContain(Redacted.value(email))
        expect(history).not.toContain(Redacted.value(code))
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(
        RequestEntryEmailOtp.toLayer(() => Effect.succeed("acknowledged"))
      ),
      Effect.provide(SignInEmailOtp.toLayer(() => Effect.succeed("signedIn")))
    )
  ))
