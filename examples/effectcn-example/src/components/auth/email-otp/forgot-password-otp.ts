import {
  type CaptchaBinding,
  AuthSettings,
  readEmailOtpOptions,
  RequestPasswordResetOtp,
  RequestPasswordResetOtpOutcome,
  type EmailOtpOptions
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardHeader, cardContent, cardTitle } from "../../ui/card"
import {
  emailIssue,
  normalizedEmail,
  privateText,
  recoveryProps
} from "./email-recovery-fields"

export const ForgotPasswordOtpEvent = UiSchema.TaggedEnum({
  RequestAcknowledged: { email: privateText }
})
const Message = UiSchema.TaggedEnum({
  SubmittedEmail: { email: privateText },
  SettledRequest: { outcome: RequestPasswordResetOtpOutcome }
})
const Phase = UiSchema.TaggedEnum({
  Editing: { error: Schema.String },
  Pending: { email: privateText },
  Acknowledged: {}
})
const Def = Html.component({
  name: "ForgotPasswordOtp",
  props: Schema.Struct(recoveryProps),
  model: Schema.Struct({ phase: Phase }),
  message: Message,
  events: ForgotPasswordOtpEvent,
  restore: false
})

export function makeForgotPasswordOtp(
  options: EmailOtpOptions,
  localization: AuthSettings["Service"]["localization"],
  captcha?: CaptchaBinding
) {
  const copy = localization.auth
  return Def.make({
    init: () => ({ phase: Phase.Editing({ error: "" }) }),
    update: {
      SubmittedEmail: ($, { email }) => {
        if (!Phase.is("Editing")($.model.phase)) return $
        const nextEmail = normalizedEmail(email)
        const error = emailIssue(nextEmail, copy)
        if (error) return $.evolve({ phase: Phase.Editing({ error }) })
        return $.evolve({ phase: Phase.Pending({ email: nextEmail }) }).run(
          RequestPasswordResetOtp.make({ email: nextEmail }).pipe(
            Command.map((outcome) => Message.SettledRequest({ outcome }))
          )
        )
      },
      SettledRequest: ($, { outcome }) => {
        const { phase } = $.model
        if (!Phase.is("Pending")(phase)) return $
        if (outcome !== "acknowledged")
          return $.evolve({
            phase: Phase.Editing({ error: localization.errors.generic })
          })
        return $.evolve({ phase: Phase.Acknowledged() }).emit(
          ForgotPasswordOtpEvent.RequestAcknowledged({ email: phase.email })
        )
      }
    },
    view: (h, { phase }) => {
      const pending = Phase.is("Pending")(phase)
      return card(h, {
        className: `w-full max-w-sm ${h.props.className ?? ""}`
      }).children(
        cardHeader(h).children(cardTitle(h).children(copy.forgotPassword)),
        cardContent(h).children(
          !Phase.is("Acknowledged")(phase) &&
            h.form
              .class("grid gap-4")
              .attrs({
                method: "post",
                novalidate: "",
                "aria-busy": pending ? "true" : "false"
              })
              .on(
                "submit",
                ({ fields }) =>
                  Message.SubmittedEmail({
                    email: Redacted.make(fields["email"] ?? "")
                  }),
                { preventDefault: "always" }
              )
              .children(
                h.label.class("grid gap-2").children(
                  copy.email,
                  h.input
                    .attrs({
                      name: "email",
                      type: "email",
                      required: "",
                      autocomplete: "email",
                      placeholder: copy.emailPlaceholder
                    })
                    .disabled(pending)
                    .class(inputVariants())
                ),
                Phase.is("Editing")(phase) &&
                  phase.error &&
                  h.p.attr("role", "alert").children(phase.error),
                captcha &&
                  h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
                Button(h, {
                  props: { type: "submit", disabled: pending }
                }).children(options.localization.sendCode)
              ),
          h.props.signInHref &&
            h.p
              .class("mt-4 text-center text-sm")
              .children(
                copy.rememberYourPassword,
                " ",
                h.a
                  .attr("href", h.props.signInHref)
                  .class("underline")
                  .children(copy.signIn)
              )
        )
      )
    }
  })
}
export const forgotPasswordOtpWithCaptcha = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) =>
    readEmailOtpOptions(settings).pipe(
      Option.filter((options) => options.passwordReset),
      Option.map((options) =>
        makeForgotPasswordOtp(options, settings.localization, captcha)
      )
    )
  )

export const forgotPasswordOtpFromSettings = forgotPasswordOtpWithCaptcha()
