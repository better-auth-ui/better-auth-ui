import {
  AuthSettings,
  accountSettingsLayer,
  emailOtpPlugin,
  RequestCurrentAddressOtp,
  RequestNewAddressOtp,
  ConfirmNewAddressOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option, Redacted } from "effect"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { MessageLog } from "effect/ui"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  changeEmailOtpFromSettings,
  ChangeEmailOtpEvent,
  ChangeEmailOtpMessage,
  changeEmailOtpAccountLayer
} from "./components/auth/email-otp/change-email-otp"
import {
  ReadChangeAddressOwner,
  RequestSingleAddressOtp,
  ConfirmSingleAddressOtp
} from "./components/auth/email-otp/change-email-otp-commands"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const configured = (...plugins: ReturnType<typeof emailOtpPlugin>[]) =>
  changeEmailOtpFromSettings.pipe(
    Effect.provide(AuthSettings.layer({ authClient, plugins }))
  )
const form = Locator.tag("form")
const button = (name: string) => HtmlLocator.role("button", { name })
const email = Redacted.make("next@example.test")
const owner = Option.some(Redacted.make("owner@example.test"))
const code = Redacted.make("0192")
const submit = (fields: globalThis.Record<string, string>) => ({
  fields,
  entries: []
})
it.each([false, true])(
  "legacy adapter acknowledgement is not a mutation; changed=%s, with private history",
  (changed) => {
    let address = "owner@example.test"
    const account = accountSettingsLayer((path) => {
      if (path.endsWith("/email/request"))
        return Promise.resolve(Response.json({ confirmed: true }))
      if (path.endsWith("/email/confirm")) {
        if (changed) address = Redacted.value(email)
        return Promise.resolve(Response.json({ confirmed: true }))
      }
      const identity = { name: "Fixture", email: address, image: null }
      return Promise.resolve(
        Response.json({
          profile: { ...identity, emailVerified: true, username: null },
          sessions: [{ ...identity, active: true, sessionId: "fixture" }]
        })
      )
    })
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const component = Option.getOrThrow(
            yield* configured(
              emailOtpPlugin({ changeEmail: true, otpLength: 4 })
            )
          )
          const root = yield* TestHost.mount(component, {})
          yield* TestHost.settle
          root.send(ChangeEmailOtpMessage.SubmittedAddress({ email }))
          yield* TestHost.settle
          expect(root.emitted).toStrictEqual([])
          root.send(ChangeEmailOtpMessage.SubmittedCode({ code }))
          yield* TestHost.settle
          expect(root.emitted).toStrictEqual(
            changed ? [ChangeEmailOtpEvent.AccountChanged()] : []
          )
          const encoder = MessageLog.makeEncoder()
          const history = JSON.stringify(
            root.log().map((entry) => encoder.encode(entry))
          )
          expect(history).toContain("~redacted")
          expect(history).not.toMatch(
            /owner@example\.test|next@example\.test|0192/u
          )
        })
      ).pipe(
        Effect.provide(TestHost.layer()),
        Effect.provide(changeEmailOtpAccountLayer.pipe(Layer.provide(account))),
        Effect.provide(
          RequestCurrentAddressOtp.toLayer(() =>
            Effect.die("Unexpected two-address command")
          )
        ),
        Effect.provide(
          RequestNewAddressOtp.toLayer(() =>
            Effect.die("Unexpected two-address command")
          )
        ),
        Effect.provide(
          ConfirmNewAddressOtp.toLayer(() =>
            Effect.die("Unexpected two-address command")
          )
        )
      )
    )
  }
)

it("omits a disabled or absent plugin", () => {
  for (const plugins of [[], [emailOtpPlugin({ verifyCurrentEmail: true })]])
    expect(Effect.runSync(configured(...plugins))).toStrictEqual(Option.none())
})
it.each([true, false])(
  "verifyCurrentEmail=%s uses explicit phase-specific requests",
  (verifyCurrentEmail) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const component = Option.getOrThrow(
            yield* configured(
              emailOtpPlugin({
                changeEmail: true,
                verifyCurrentEmail,
                otpLength: 4,
                localization: {
                  confirmCurrentEmail: "Current proof",
                  confirmNewEmail: "New proof",
                  verifyCode: "Check proof"
                }
              })
            )
          )
          const scene = yield* HtmlScene.make(component, {
            className: "custom-card"
          })
          scene
            .resolve(ReadChangeAddressOwner, owner)
            .fire(form, "submit", submit({ email: " NEXT@Example.test " }))
          if (verifyCurrentEmail) {
            scene
              .keepPending(RequestCurrentAddressOtp)
              .fire(form, "submit", submit({ email: "oops" }))
              .expectExact(RequestCurrentAddressOtp.make())
              .resolve(RequestCurrentAddressOtp, "acknowledged")
              .expect(Locator.text("Current proof"))
              .toExist()
            scene
              .fire(form, "submit", submit({ otp: "123" }))
              .expectExact()
              .expect(Locator.text("Enter the 4-digit code"))
              .toExist()
              .fire(form, "submit", submit({ otp: "0192" }))
              .expectExact(
                RequestNewAddressOtp.make({
                  newEmail: email,
                  currentCode: code
                })
              )
              .resolve(RequestNewAddressOtp, "acknowledged")
          } else
            scene
              .expectExact(RequestSingleAddressOtp.make({ newEmail: email }))
              .resolve(RequestSingleAddressOtp, "acknowledged")
          scene
            .expect(Locator.text("New proof"))
            .toExist()
            .expect(button("Check proof"))
            .toExist()
          expect(scene.current.emitted).toStrictEqual([])
          scene.click(button("Resend"))
          if (verifyCurrentEmail) {
            scene
              .expectExact(RequestCurrentAddressOtp.make())
              .resolve(RequestCurrentAddressOtp, "acknowledged")
              .fire(form, "submit", submit({ otp: "0192" }))
              .resolve(RequestNewAddressOtp, "acknowledged")
          } else scene.resolve(RequestSingleAddressOtp, "acknowledged")
          scene.fire(form, "submit", submit({ otp: "0192" }))
          if (verifyCurrentEmail)
            scene
              .expectExact(
                ConfirmNewAddressOtp.make({ newEmail: email, newCode: code })
              )
              .resolve(ConfirmNewAddressOtp, "unconfirmed")
          else scene.resolve(ConfirmSingleAddressOtp, "unconfirmed")
          scene.expect(HtmlLocator.role("alert")).toExist().expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          scene.fire(form, "submit", submit({ otp: "0192" }))
          if (verifyCurrentEmail) scene.resolve(ConfirmNewAddressOtp, "changed")
          else scene.resolve(ConfirmSingleAddressOtp, "changed")
          scene
            .emitted(ChangeEmailOtpEvent.AccountChanged())
            .expect(Locator.text("Profile updated successfully"))
            .toExist()
        })
      )
    )
)
