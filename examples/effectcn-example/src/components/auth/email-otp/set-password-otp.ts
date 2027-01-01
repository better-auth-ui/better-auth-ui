import {
  AuthSettings,
  readEmailOtpOptions,
  type EmailOtpOptions
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent } from "../../ui/card"
import { passwordProps } from "../settings/security/configuration"
import {
  RequestSecurityPasswordReset,
  SecurityMutationResult
} from "../settings/security/commands"
import {
  EstablishOtpPassword,
  EstablishPasswordOutcome
} from "./set-password-otp-commands"

const secret = Schema.Redacted(Schema.String)
export const SetPasswordOtpMessage = UiSchema.TaggedEnum({
  RequestedCode: {},
  SettledRequest: { outcome: SecurityMutationResult },
  SubmittedPassword: {
    otp: secret,
    newPassword: secret,
    matched: Schema.Boolean
  },
  SettledSetup: { outcome: EstablishPasswordOutcome }
})
export const SetPasswordOtpEvent = UiSchema.TaggedEnum({
  PasswordEstablished: {}
})
const M = SetPasswordOtpMessage
const Def = Html.component({
  name: "SetPasswordOtp",
  props: passwordProps,
  message: M,
  events: SetPasswordOtpEvent,
  model: Schema.Struct({
    phase: Schema.Literals([
      "ready",
      "sending",
      "challenge",
      "resending",
      "setting",
      "done",
      "signInRequired"
    ]),
    error: Schema.String,
    revision: Schema.Number
  }),
  restore: false
})
export function makeSetPasswordOtp(
  options: EmailOtpOptions,
  copy: AuthSettings["Service"]["localization"]
) {
  const labels = options.localization
  const passwordField = Def.fragment(
    (h, name: "newPassword" | "confirmPassword", busy: boolean) =>
      h.label.class("grid gap-2 text-sm font-medium").children(
        copy.auth[name],
        h.input
          .attrs({
            name,
            type: "password",
            autocomplete: "new-password",
            spellcheck: "false",
            required: ""
          })
          .class(inputVariants())
          .disabled(busy)
      )
  )
  return Def.make({
    init: () => ({ phase: "ready", error: "", revision: 0 }),
    update: {
      RequestedCode: ($) => {
        const phase = $.model.phase
        if (phase !== "ready" && phase !== "challenge") return $
        return $.evolve({
          phase: phase === "ready" ? "sending" : "resending",
          error: ""
        }).run(
          RequestSecurityPasswordReset.make({ method: "otp" }).pipe(
            Command.map((outcome) => M.SettledRequest({ outcome }))
          )
        )
      },

      SettledRequest: ($, { outcome }) => {
        const phase = $.model.phase
        if (phase !== "sending" && phase !== "resending") return $
        if (outcome === "confirmed")
          return $.evolve({
            phase: "challenge",
            revision: $.model.revision + 1,
            error: ""
          })
        return $.evolve({
          phase: phase === "sending" ? "ready" : "challenge",
          error:
            outcome === "reauthentication-required"
              ? copy.errors.sessionExpired
              : copy.errors.generic
        })
      },

      SubmittedPassword: ($, { otp, newPassword, matched }) => {
        if ($.model.phase !== "challenge") return $
        const digits = Redacted.value(otp)
        if (digits.length !== options.otpLength || !/^\d+$/u.test(digits))
          return $.evolve({
            error: labels.codeLengthMismatch.replace(
              "{{length}}",
              String(options.otpLength)
            )
          })
        const length = Redacted.value(newPassword).length
        const min = $.props.minPasswordLength ?? 8
        const max = $.props.maxPasswordLength ?? 128
        if (length < min)
          return $.evolve({
            error: copy.auth.tooShort.replace("{{min}}", String(min))
          })
        if (length > max)
          return $.evolve({
            error: copy.auth.tooLong.replace("{{max}}", String(max))
          })
        if (!matched) return $.evolve({ error: copy.auth.passwordsDoNotMatch })
        return $.evolve({ phase: "setting", error: "" }).run(
          EstablishOtpPassword.make({ otp, newPassword }).pipe(
            Command.map((outcome) => M.SettledSetup({ outcome }))
          )
        )
      },

      SettledSetup: ($, { outcome }) => {
        if ($.model.phase !== "setting") return $
        if (outcome === "signInRequired")
          return $.evolve({ phase: "signInRequired", error: "" })
        return outcome === "established"
          ? $.evolve({ phase: "done", error: "" }).emit(
              SetPasswordOtpEvent.PasswordEstablished()
            )
          : $.evolve({
              phase: "challenge",
              error: copy.errors.generic,
              revision: $.model.revision + 1
            })
      }
    },
    view: Def.view((h, model) => {
      const challenge =
        model.phase === "challenge" ||
        model.phase === "setting" ||
        model.phase === "resending"
      const busy = model.phase !== "ready" && model.phase !== "challenge"
      return card(h)
        .class(h.props.className)
        .children(
          cardContent(h)
            .class("grid gap-4")
            .children(
              h.p
                .class("text-sm font-medium")
                .children(copy.settings.setPassword),
              challenge &&
                h.form
                  .key(`setup:${model.revision}`)
                  .attrs({
                    "aria-label": copy.settings.setPassword,
                    method: "post",
                    novalidate: ""
                  })
                  .class("grid gap-3")
                  .on(
                    "submit",
                    ({ fields }) =>
                      M.SubmittedPassword({
                        otp: Redacted.make(fields["otp"] ?? ""),
                        newPassword: Redacted.make(fields["newPassword"] ?? ""),
                        matched:
                          !h.props.confirmPassword ||
                          fields["confirmPassword"] === fields["newPassword"]
                      }),
                    { preventDefault: "always" }
                  )
                  .children(
                    h.p
                      .attr("role", "status")
                      .children(copy.auth.checkYourEmailTitle),
                    h.label.class("grid gap-2 text-sm font-medium").children(
                      labels.code,
                      h.input
                        .attrs({
                          name: "otp",
                          type: "text",
                          inputmode: "numeric",
                          autocomplete: "one-time-code",
                          maxlength: String(options.otpLength)
                        })
                        .class(inputVariants())
                        .disabled(busy)
                    ),
                    passwordField(h, "newPassword", busy),
                    h.props.confirmPassword &&
                      passwordField(h, "confirmPassword", busy),
                    Button(h, {
                      props: { type: "submit", disabled: busy }
                    }).children(copy.settings.setPassword)
                  ),
              model.phase === "signInRequired" &&
                h.a
                  .attr("href", h.props.reauthenticateHref ?? "/auth/sign-in")
                  .children(copy.settings.reauthenticationAction),
              model.phase !== "done" &&
                model.phase !== "signInRequired" &&
                Button(h, {
                  props: { type: "button", disabled: busy },
                  onPress: M.RequestedCode()
                }).children(challenge ? copy.auth.resend : labels.sendCode),
              model.phase === "done" &&
                h.p
                  .attr("role", "status")
                  .children(copy.settings.changePasswordSuccess),
              model.error && h.p.attr("role", "alert").children(model.error)
            )
        )
    })
  })
}
export const setPasswordOtpFromSettings = Effect.map(AuthSettings, (settings) =>
  readEmailOtpOptions(settings).pipe(
    Option.filter((options) => options.passwordReset),
    Option.map((options) => makeSetPasswordOtp(options, settings.localization))
  )
)
