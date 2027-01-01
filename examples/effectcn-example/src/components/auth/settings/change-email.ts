import { localization } from "@better-auth-ui/core"
import { emailOtpLocalization } from "@better-auth-ui/core/plugins/email-otp"
import { Option, Redacted } from "effect"
import { Button } from "effect/ui/kit"
import { card, cardContent, cardFooter } from "../../ui/card"
import { accountButtonClass, accountInputClass } from "./styles"
import { AccountFormDef, Email, Message, type Model } from "./shared-definition"

const emailField = AccountFormDef.fragment(
  (h, { address, disabled }: { address: string; disabled: boolean }) =>
    h.label.class("grid gap-2 text-sm leading-snug font-medium").children(
      "Email",
      h.input
        .attrs({
          "data-slot": "input",
          type: "email",
          name: "email",
          value: address,
          autocomplete: "email",
          required: "",
          readonly: disabled ? "" : undefined
        })
        .class(accountInputClass)
    )
)

const newCodeField = AccountFormDef.fragment(
  (
    h,
    {
      address,
      disabled,
      attempt
    }: { address: string; disabled: boolean; attempt: number }
  ) =>
    h.div.class("grid gap-3").children(
      h.p
        .class("text-sm text-muted-foreground")
        .children(
          emailOtpLocalization.confirmEmailDescription.replace(
            "{{email}}",
            address
          )
        ),
      h.label.class("grid gap-2 text-sm leading-snug font-medium").children(
        emailOtpLocalization.confirmNewEmail,
        h.input
          .key(`otp-${attempt}`)
          .attrs({
            "data-slot": "input",
            type: "text",
            name: "otp",
            autocomplete: "one-time-code",
            inputmode: "numeric",
            pattern: "[0-9]{6}",
            maxlength: "6",
            required: "",
            spellcheck: "false",
            autocorrect: "off",
            autocapitalize: "none",
            readonly: disabled ? "" : undefined
          })
          .class(accountInputClass, "max-w-40 tracking-[0.35em]")
      )
    )
)

export const changeEmail = AccountFormDef.fragment(
  (
    h,
    {
      email,
      maybeAddress,
      pending,
      revision,
      className
    }: {
      readonly email: Model["email"]
      readonly maybeAddress: Option.Option<string>
      readonly pending: boolean
      readonly revision: number
      readonly className?: string | undefined
    }
  ) => {
    const hasCode =
      Email.is("Verifying")(email) || Email.is("Confirming")(email)
    const disabled = pending || Option.isNone(maybeAddress)

    return h.div.children(
      h.h2
        .class("mb-3 text-sm font-semibold")
        .children(localization.settings.changeEmail),
      h.form
        .key(`email-${revision}-${hasCode ? "code" : "address"}`)
        .attrs({
          "aria-label": localization.settings.changeEmail,
          "aria-busy": pending ? "true" : "false",
          method: "post"
        })
        .on(
          "submit",
          ({ fields }) =>
            hasCode
              ? Message.SubmittedCode({
                  code: Redacted.make(fields["otp"] ?? "")
                })
              : Message.SubmittedEmail({
                  address: Redacted.make(fields["email"] ?? "")
                }),
          { preventDefault: "always" }
        )
        .children(
          card(h, {
            ...(className === undefined ? {} : { className })
          }).children(
            cardContent(h).children(
              hasCode
                ? newCodeField(h, {
                    address: Redacted.value(email.address),
                    disabled,
                    attempt: email.attempt
                  })
                : Option.match(maybeAddress, {
                    onNone: () =>
                      pending &&
                      h.div
                        .attr("aria-hidden", "true")
                        .class("h-8 w-full animate-pulse rounded-md bg-muted"),
                    onSome: (address) => emailField(h, { address, disabled })
                  })
            ),
            cardFooter(h)
              .class("gap-3")
              .children(
                hasCode &&
                  Button(h, {
                    props: { type: "button", disabled },
                    onPress: Message.CancelledEmailChange()
                  })
                    .class(accountButtonClass("outline"))
                    .children(localization.settings.cancel),
                Button(h, { props: { type: "submit", disabled } })
                  .class(accountButtonClass())
                  .children(
                    hasCode
                      ? emailOtpLocalization.verifyCode
                      : localization.settings.updateEmail
                  )
              )
          )
        )
    )
  }
)
