import type { AuthSettings, EmailOtpOptions } from "@better-auth-ui/effect-ui"
import { Redacted } from "effect"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent } from "../../ui/card"
import {
  Def,
  Phase,
  ChangeEmailOtpMessage as M
} from "./change-email-otp-definition"

type Model = typeof Def.model.Type
function stage(phase: Model["phase"]) {
  return Phase.match(phase, {
    Challenge: (challenge) => challenge.stage,
    Sending: ({ back }) => back,
    CheckingCurrent: () => "current" as const,
    Confirming: () => "new" as const,
    Editing: () => "editing" as const,
    Loading: () => "editing" as const,
    Unavailable: () => "editing" as const
  })
}
export function changeEmailOtpView(
  options: EmailOtpOptions,
  copy: AuthSettings["Service"]["localization"]
) {
  const labels = options.localization
  const field = Def.fragment((h, model: Model) => {
    const step = stage(model.phase)
    const address = step === "editing"
    const disabled =
      !Phase.is("Editing")(model.phase) && !Phase.is("Challenge")(model.phase)
    const label =
      step === "current" ? labels.confirmCurrentEmail : labels.confirmNewEmail
    return h.label.class("grid gap-2 text-sm font-medium").children(
      address ? copy.auth.email : label,
      address
        ? h.input
            .attrs({
              name: "email",
              type: "email",
              autocomplete: "email",
              value: Redacted.value(model.owner),
              placeholder: copy.auth.emailPlaceholder
            })
            .class(inputVariants())
            .disabled(disabled)
        : h.input
            .attrs({
              name: "otp",
              type: "text",
              autocomplete: "one-time-code",
              inputmode: "numeric",
              maxlength: String(options.otpLength),
              spellcheck: "false"
            })
            .class(inputVariants())
            .disabled(disabled)
    )
  })
  return Def.fragment((h, model: Model) => {
    const { phase, notice } = model
    const address = stage(phase) === "editing"
    const busy = !Phase.is("Challenge")(phase) && !Phase.is("Editing")(phase)
    const feedback = {
      none: "",
      ack: copy.settings.changeEmailSuccess,
      changed: copy.settings.profileUpdatedSuccess,
      invalid: copy.auth.invalidEmail,
      length: labels.codeLengthMismatch.replace(
        "{{length}}",
        String(options.otpLength)
      ),
      error: copy.errors.generic
    }
    const error =
      notice === "invalid" || notice === "error" || notice === "length"
    return h.div.children(
      h.h2
        .class("mb-3 text-sm font-semibold")
        .children(copy.settings.changeEmail),
      card(
        h,
        h.props.className === undefined ? {} : { className: h.props.className }
      ).children(
        cardContent(h).children(
          h.form
            .key(`${stage(phase)}-${model.revision}`)
            .attrs({
              method: "post",
              novalidate: "",
              "aria-label": copy.settings.changeEmail,
              "aria-busy": busy ? "true" : "false"
            })
            .on(
              "submit",
              ({ fields }) =>
                address
                  ? M.SubmittedAddress({
                      email: Redacted.make(fields["email"] ?? "")
                    })
                  : M.SubmittedCode({
                      code: Redacted.make(fields["otp"] ?? "")
                    }),
              { preventDefault: "always" }
            )
            .class("grid gap-4")
            .children(
              field(h, model),
              notice !== "none" &&
                h.p
                  .attr("role", error ? "alert" : "status")
                  .children(feedback[notice]),
              h.div.class("flex flex-wrap gap-2").children(
                Button(h, {
                  props: { type: "submit", disabled: busy }
                }).children(
                  address ? copy.settings.updateEmail : labels.verifyCode
                ),
                !address &&
                  Button(h, {
                    variant: "outline",
                    props: { type: "button", disabled: busy },
                    onPress: M.RequestedResend()
                  }).children(copy.auth.resend),
                !address &&
                  Button(h, {
                    variant: "ghost",
                    props: { type: "button", disabled: busy },
                    onPress: M.Cancelled()
                  }).children(copy.settings.cancel),
                Phase.is("Unavailable")(phase) &&
                  Button(h, {
                    props: { type: "button" },
                    onPress: M.RetriedRead()
                  }).children(copy.auth.callbackContinue)
              )
            )
        )
      )
    )
  })
}
