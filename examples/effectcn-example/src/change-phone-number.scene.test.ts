import {
  AuthSettings,
  phoneNumberPlugin,
  ReadAccountPhone,
  SendAccountPhoneOtp,
  VerifyAccountPhone,
  RemoveAccountPhone
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { OTPField } from "effect/ui/kit"
import { MessageLog } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  changePhoneNumberFromSettings,
  ChangePhoneNumberMessage as Message
} from "./components/auth/phone-number/change-phone-number"
import { createPhoneNumberValue } from "@better-auth-ui/core/plugins/phone-number"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const settings = AuthSettings.layer({
  authClient,
  plugins: [
    phoneNumberPlugin({
      changePhoneNumber: true,
      countries: ["US"],
      otpLength: 4,
      localization: { changePhoneNumber: "Edit contact" }
    })
  ]
})
const ownerId = Redacted.make("fixture-owner")
const phoneNumber = Redacted.make("+12025550124")
const code = Redacted.make("0195")
const empty = { _tag: "Ready", ownerId, phoneNumber: null } as const
const verified = { ...empty, phoneNumber }
const button = (name: string) => HtmlLocator.role("button", { name })
const phone = Locator.attr("name", "phoneNumber")
const form = Locator.tag("form")
const submit = { fields: {}, entries: [] }
it.each([false, true])(
  "does not offer a card without an enabled plugin (installed=%s)",
  (installed) =>
    Effect.runPromise(
      changePhoneNumberFromSettings.pipe(
        Effect.tap((component) =>
          Effect.sync(() => {
            expect(Option.isNone(component)).toBe(true)
          })
        ),
        Effect.asVoid,
        Effect.provide(
          AuthSettings.layer({
            authClient,
            plugins: installed
              ? [phoneNumberPlugin({ changePhoneNumber: false })]
              : []
          })
        )
      )
    )
)
it("adds a number only after verification, prevents duplicate submits, and reloads ambiguous removal", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(
          Option.getOrThrow(yield* changePhoneNumberFromSettings),
          {}
        )
        scene
          .expect(HtmlLocator.role("heading", { name: "Edit contact" }))
          .toExist()
          .expectExact(ReadAccountPhone)
          .resolve(ReadAccountPhone, empty)
          .expect(button("Remove phone number"))
          .toBeAbsent()
          .fire(form, "submit", submit)
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a valid phone number")
          .fire(phone, "input", { value: "2025550124" })
          .fire(form, "submit", submit)
          .keepPending(SendAccountPhoneOtp)
          .fire(form, "submit", submit)
          .expectExact(SendAccountPhoneOtp.make({ ownerId, phoneNumber }))
          .resolve(SendAccountPhoneOtp, "acknowledged")
          .expect(button("Verify code"))
          .toBeDisabled()
        scene
          .childEmit(OTPField, {
            _tag: "Updated",
            value: code,
            reason: "input-paste"
          })
          .fire(form, "submit", submit)
          .keepPending(VerifyAccountPhone)
          .fire(form, "submit", submit)
          .expectExact(VerifyAccountPhone.make({ ownerId, phoneNumber, code }))
          .resolve(VerifyAccountPhone, "updated")
          .expect(button("Remove phone number"))
          .toExist()
          .click(button("Remove phone number"))
          .expect(HtmlLocator.role("alertdialog"))
          .toExist()
          .click(button("Cancel"))
          .expectExact()
          .click(button("Remove phone number"))
          .click(
            Locator.inside(
              HtmlLocator.role("alertdialog"),
              button("Remove phone number")
            )
          )
          .expectExact(RemoveAccountPhone.make({ ownerId }))
          .resolve(RemoveAccountPhone, "unavailable")
          .expectExact(ReadAccountPhone)
          .resolve(ReadAccountPhone, empty)
          .expect(button("Remove phone number"))
          .toBeAbsent()
          .expect(HtmlLocator.role("alert"))
          .toExist()
        expect(() =>
          scene.expect(HtmlLocator.role("status")).toBeAbsent()
        ).not.toThrow()
      }).pipe(Effect.provide(settings))
    )
  ))
it("restores current phone on cancellation; refreshes an ambiguous verification without claiming success", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(
          Option.getOrThrow(yield* changePhoneNumberFromSettings),
          {}
        )
        const current = createPhoneNumberValue(
          Redacted.value(phoneNumber),
          "US"
        ).display
        scene
          .resolve(ReadAccountPhone, verified)
          .expect(phone)
          .toHaveValue(current)
          .fire(phone, "input", { value: "2025550123" })
          .fire(form, "submit", submit)
          .resolve(SendAccountPhoneOtp, "acknowledged")
          .click(button("Cancel"))
          .expect(phone)
          .toHaveValue(current)
          .fire(phone, "input", { value: "2025550123" })
          .fire(form, "submit", submit)
          .resolve(SendAccountPhoneOtp, "acknowledged")
          .childEmit(OTPField, {
            _tag: "Updated",
            value: code,
            reason: "input-paste"
          })
          .fire(form, "submit", submit)
          .resolve(VerifyAccountPhone, "rejected")
          .expect(button("Verify code"))
          .toBeDisabled()
          .childEmit(OTPField, {
            _tag: "Updated",
            value: code,
            reason: "input-paste"
          })
          .fire(form, "submit", submit)
          .resolve(VerifyAccountPhone, "unavailable")
          .expectExact(ReadAccountPhone)
          .resolve(ReadAccountPhone, { _tag: "SignedOut" })
          .expect(phone)
          .toBeAbsent()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Please sign in again to continue.")
        expect(() =>
          scene.expect(HtmlLocator.role("status")).toBeAbsent()
        ).not.toThrow()
      }).pipe(Effect.provide(settings))
    )
  ))
it("omits phone drafts, owner and OTP from encoded runtime history", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* TestHost.mount(
          Option.getOrThrow(yield* changePhoneNumberFromSettings),
          {}
        )
        yield* TestHost.settle
        const draft = createPhoneNumberValue("2025550123", "US")
        root.send(Message.EditedPhone({ draft: Redacted.make(draft) }))
        root.send(Message.Submitted())
        yield* TestHost.settle
        root.send(Message.EditedCode({ code }))
        root.send(Message.Submitted())
        yield* TestHost.settle
        const encoder = MessageLog.makeEncoder()
        const encoded = JSON.stringify(
          root.log().map((item) => encoder.encode(item))
        )
        expect(encoded).toContain("~redacted")
        expect(encoded).toContain("VerifyAccountPhone")
        for (const secret of [
          Redacted.value(code),
          Redacted.value(ownerId),
          Redacted.value(phoneNumber),
          draft.display,
          draft.e164
        ])
          expect(encoded).not.toContain(secret)
      }).pipe(
        Effect.provide(TestHost.layer()),
        Effect.provide(settings),
        Effect.provide(
          ReadAccountPhone.toLayer(() => Effect.succeed(verified))
        ),
        Effect.provide(
          SendAccountPhoneOtp.toLayer(() => Effect.succeed("acknowledged"))
        ),
        Effect.provide(
          VerifyAccountPhone.toLayer(() => Effect.succeed("updated"))
        ),
        Effect.provide(
          RemoveAccountPhone.toLayer(() => Effect.succeed("removed"))
        )
      )
    )
  ))

it("retries an unavailable read and reports removal only after confirmation", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(
          Option.getOrThrow(yield* changePhoneNumberFromSettings),
          { retryLabel: "Read again" }
        )
        scene
          .resolve(ReadAccountPhone, { _tag: "Unavailable" })
          .expect(phone)
          .toBeAbsent()
          .click(button("Read again"))
          .expectExact(ReadAccountPhone)
          .resolve(ReadAccountPhone, verified)
          .click(button("Remove phone number"))
          .click(
            Locator.inside(
              HtmlLocator.role("alertdialog"),
              button("Remove phone number")
            )
          )
          .keepPending(RemoveAccountPhone)
          .expect(
            Locator.inside(HtmlLocator.role("alertdialog"), button("Cancel"))
          )
          .toBeDisabled()
          .resolve(RemoveAccountPhone, "removed")
          .expect(phone)
          .toHaveValue("")
          .expect(button("Remove phone number"))
          .toBeAbsent()
          .expect(HtmlLocator.role("status"))
          .toHaveText("Phone number removed")
        expect(() =>
          scene.expect(HtmlLocator.role("alert")).toBeAbsent()
        ).not.toThrow()
      }).pipe(Effect.provide(settings))
    )
  ))
