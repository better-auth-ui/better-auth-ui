import { validateEmailAddress } from "@better-auth-ui/core"
import {
  type CaptchaBinding,
  AuthSettings,
  type EmailOtpOptions,
  readEmailOtpOptions,
  RequestEntryEmailOtp,
  VerifySignUpEmailOtp
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Stream } from "effect"
import { Command, Subscription } from "effect/ui"
import {
  VerifyEmailOtpDefinition as Def,
  VerifyEmailOtpMessage as Message,
  VerifyEmailOtpEvent
} from "./verify-email-otp-definition"
import { verifyEmailOtpView } from "./verify-email-otp-view"

import { validEntryCode } from "./email-otp-entry-definition"

export {
  VerifyEmailOtpMessage,
  VerifyEmailOtpEvent
} from "./verify-email-otp-definition"

export { verifyEmailContinuation } from "./verify-email-otp-continuation"

function requestCode(email: Redacted.Redacted) {
  return RequestEntryEmailOtp.make({
    email,
    purpose: "email-verification"
  }).pipe(Command.map((outcome) => Message.SettledRequest({ outcome })))
}

export function makeVerifyEmailOtp(
  options: EmailOtpOptions,
  localization: AuthSettings["Service"]["localization"],
  captcha?: CaptchaBinding
) {
  const copy = localization.auth
  return Def.make({
    init: ({ props }) => ({
      phase: "entry",
      email: props.pendingEmail ?? Redacted.make(""),
      code: Redacted.make(""),
      cooldown: 0,
      error: ""
    }),
    subscriptions: ({ model }) => [
      model.cooldown > 0 &&
        Subscription.make(
          "cooldown",
          Stream.tick("1 second").pipe(
            Stream.drop(1),
            Stream.as(Message.TickedCooldown())
          )
        )
    ],
    update: {
      EditedEmail: ($, { email }) =>
        $.model.phase === "entry" ? $.evolve({ email, error: "" }) : $,

      RequestedCode: ($) => {
        if ($.model.phase !== "entry") {
          return $
        }
        const normalized = Redacted.value($.model.email).trim().toLowerCase()
        const invalid = validateEmailAddress(normalized, {
          requiredMessage: copy.fieldRequired,
          invalidMessage: copy.invalidEmail
        })
        if (invalid) {
          return $.evolve({ error: invalid.message })
        }
        const nextEmail = Redacted.make(normalized)
        return $.evolve({ phase: "sending", email: nextEmail, error: "" }).run(
          requestCode(nextEmail)
        )
      },

      RequestedResend: ($) =>
        $.model.phase === "challenge" && $.model.cooldown === 0
          ? $.evolve({ phase: "resending", error: "" }).run(
              requestCode($.model.email)
            )
          : $,

      SettledRequest: ($, { outcome }) => {
        const { phase } = $.model
        if (phase !== "sending" && phase !== "resending") {
          return $
        }
        return outcome === "acknowledged"
          ? $.evolve({
              phase: "challenge",
              cooldown: 60,
              error: "",
              code: Redacted.make("")
            }).emit(
              VerifyEmailOtpEvent.RequestAcknowledged({ email: $.model.email })
            )
          : $.evolve({
              phase: phase === "sending" ? "entry" : "challenge",
              error: localization.errors.generic
            })
      },

      ChangedEmail: ($) =>
        $.model.phase === "challenge"
          ? $.evolve({
              phase: "entry",
              cooldown: 0,
              code: Redacted.make(""),
              error: ""
            }).emit(VerifyEmailOtpEvent.ChangedEmail())
          : $,

      TickedCooldown: ($) =>
        $.model.cooldown > 0 ? $.evolve({ cooldown: $.model.cooldown - 1 }) : $,

      EditedCode: ($, { code }) =>
        $.model.phase === "challenge" ? $.evolve({ code, error: "" }) : $,

      SubmittedCode: ($, { code }) => {
        if ($.model.phase !== "challenge") {
          return $
        }
        if (!validEntryCode(Redacted.value(code), options.otpLength)) {
          return $.evolve({
            error: options.localization.codeLengthMismatch.replace(
              "{{length}}",
              String(options.otpLength)
            )
          })
        }
        return $.evolve({ phase: "verifying", error: "" }).run(
          VerifySignUpEmailOtp.make({ email: $.model.email, code }).pipe(
            Command.map((outcome) => Message.SettledVerification({ outcome }))
          )
        )
      },

      SettledVerification: ($, { outcome }) => {
        if ($.model.phase !== "verifying") {
          return $
        }
        return outcome === "verified"
          ? $.evolve({
              phase: "confirmed",
              email: Redacted.make(""),
              code: Redacted.make(""),
              cooldown: 0,
              error: ""
            }).emit(VerifyEmailOtpEvent.Verified())
          : $.evolve({
              phase: "challenge",
              code: Redacted.make(""),
              error: localization.errors.generic
            })
      }
    },
    view: verifyEmailOtpView(options, copy, captcha)
  })
}

export const verifyEmailOtpWithCaptcha = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) =>
    readEmailOtpOptions(settings).pipe(
      Option.filter((options) => options.emailVerification),
      Option.map((options) =>
        makeVerifyEmailOtp(options, settings.localization, captcha)
      )
    )
  )

export const verifyEmailOtpFromSettings = verifyEmailOtpWithCaptcha()
