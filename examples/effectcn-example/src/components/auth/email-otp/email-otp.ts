import { ethereumFromSettings, type EthereumAction } from "../sign-in-ethereum"
import { validateEmailAddress } from "@better-auth-ui/core"
import { getSsoFallbackEmail } from "@better-auth-ui/core/plugins/sso"
import {
  type CaptchaBinding,
  AuthSettings,
  type EmailOtpOptions,
  readEmailOtpOptions,
  RequestEntryEmailOtp,
  SignInEmailOtp
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Stream } from "effect"
import { Command, Subscription } from "effect/ui"
import {
  EmailOtpDefinition as Def,
  EmailOtpMessage as Message,
  EmailOtpEvent,
  validEntryCode
} from "./email-otp-entry-definition"
import { emailOtpEntryView } from "./email-otp-entry-view"

export { EmailOtpMessage, EmailOtpEvent } from "./email-otp-entry-definition"

function requestCode(email: Redacted.Redacted) {
  return RequestEntryEmailOtp.make({ email, purpose: "sign-in" }).pipe(
    Command.map((outcome) => Message.SettledRequest({ outcome }))
  )
}

export function makeEmailOtp(
  options: EmailOtpOptions,
  localization: AuthSettings["Service"]["localization"],
  ethereum?: EthereumAction,
  captcha?: CaptchaBinding
) {
  const copy = localization.auth
  return Def.make({
    init: ({ props }) => ({
      phase: "entry",
      email: props.initialEmail ?? Redacted.make(getSsoFallbackEmail()),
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
      ConfirmedEthereum: ($) =>
        $.model.phase === "entry"
          ? $.evolve({
              phase: "confirmed",
              email: Redacted.make(""),
              error: ""
            }).emit(EmailOtpEvent.SignedIn())
          : $,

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
            })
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
            })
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
          SignInEmailOtp.make({ email: $.model.email, code }).pipe(
            Command.map((outcome) => Message.SettledSignIn({ outcome }))
          )
        )
      },

      SettledSignIn: ($, { outcome }) => {
        if ($.model.phase !== "verifying") {
          return $
        }
        return outcome === "signedIn"
          ? $.evolve({
              phase: "confirmed",
              email: Redacted.make(""),
              code: Redacted.make(""),
              cooldown: 0,
              error: ""
            }).emit(EmailOtpEvent.SignedIn())
          : $.evolve({
              phase: "challenge",
              code: Redacted.make(""),
              error: localization.errors.generic
            })
      }
    },
    view: emailOtpEntryView(options, copy, ethereum, captcha)
  })
}

export const emailOtpWithCaptcha = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) =>
    readEmailOtpOptions(settings).pipe(
      Option.filter((options) => options.signIn),
      Option.map((options) =>
        makeEmailOtp(
          options,
          settings.localization,
          ethereumFromSettings(settings),
          captcha
        )
      )
    )
  )

export const emailOtpFromSettings = emailOtpWithCaptcha()
