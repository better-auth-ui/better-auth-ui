import type {
  AuthSettings,
  CaptchaBinding,
  EmailOtpOptions
} from "@better-auth-ui/effect-ui"
import { Array, Redacted } from "effect"
import { OTPField } from "effect/ui/kit"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardHeader, cardTitle, cardContent } from "../../ui/card"
import {
  VerifyEmailOtpDefinition as Def,
  VerifyEmailOtpMessage as Message
} from "./verify-email-otp-definition"

import { validEntryCode } from "./email-otp-entry-definition"

type Model = typeof Def.model.Type

export function verifyEmailOtpView(
  options: EmailOtpOptions,
  copy: AuthSettings["Service"]["localization"]["auth"],
  captcha?: CaptchaBinding
) {
  const labels = options.localization
  const emailField = Def.fragment((h, model: Model) =>
    h.div.class("grid gap-2").children(
      h.label
        .attr("for", h.id("email"))
        .class("text-sm leading-snug font-medium")
        .children(copy.email),
      h.input
        .id(h.id("email"))
        .attrs({
          name: "email",
          type: "email",
          autocomplete: "email",
          required: "",
          placeholder: copy.emailPlaceholder,
          value: Redacted.value(model.email),
          "aria-invalid": model.error ? "true" : undefined,
          "aria-describedby": model.error ? h.id("email-error") : undefined
        })
        .class(
          inputVariants({
            class:
              "h-8 rounded-lg bg-transparent px-2.5 py-1 text-base shadow-none md:text-sm dark:bg-input/30"
          })
        )
        .disabled(model.phase !== "entry")
        .on("input", ({ value }) =>
          Message.EditedEmail({ email: Redacted.make(value) })
        )
    )
  )
  const codeField = Def.fragment((h, model: Model) =>
    h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("code")).children(labels.code),
      OTPField(h, {
        props: {
          id: h.id("code"),
          value: model.code,
          name: "code",
          length: options.otpLength,
          disabled: model.phase !== "challenge"
        },
        onEmit: {
          Updated: ({ value }) => Message.EditedCode({ code: value }),
          Completed: ({ value }) => Message.SubmittedCode({ code: value }),
          Rejected: () => undefined
        },
        view: (field) =>
          field
            .root(h.div.attr("aria-label", labels.code).class("flex gap-1"))
            .children(
              ...Array.makeBy(field.length, (index) =>
                field.input({
                  index,
                  element: h.input.class(
                    inputVariants({ class: "w-9 px-0 text-center" })
                  )
                })
              )
            )
      })
    )
  )
  const entryForm = Def.fragment((h, model: Model) => {
    const entering = model.phase === "entry" || model.phase === "sending"
    const busy = model.phase !== "entry" && model.phase !== "challenge"
    return h.form
      .class(entering ? "grid gap-5" : "grid gap-4")
      .attrs({
        method: "post",
        novalidate: entering ? undefined : "",
        "aria-label": copy.verifyEmail,
        "aria-busy": busy ? "true" : "false"
      })
      .on(
        "submit",
        () =>
          entering
            ? Message.RequestedCode()
            : Message.SubmittedCode({ code: model.code }),
        { preventDefault: "always" }
      )
      .children(
        entering ? emailField(h, model) : codeField(h, model),
        model.error &&
          h.p
            .id(h.id("email-error"))
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children(model.error),
        captcha && h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
        Button(h, {
          class: "h-8 rounded-lg bg-clip-padding px-2.5 text-sm leading-5",
          props: {
            type: "submit",
            disabled:
              busy ||
              (!entering &&
                !validEntryCode(Redacted.value(model.code), options.otpLength))
          }
        }).children(entering ? labels.sendCode : labels.verifyCode),
        !entering &&
          Button(h, {
            variant: "outline",
            props: { type: "button", disabled: busy || model.cooldown > 0 },
            onPress: Message.RequestedResend()
          }).children(
            model.cooldown > 0
              ? copy.resendIn.replace("{{seconds}}", String(model.cooldown))
              : copy.resend
          ),
        !entering &&
          Button(h, {
            variant: "ghost",
            props: { type: "button", disabled: busy },
            onPress: Message.ChangedEmail()
          }).children(labels.useDifferentEmail)
      )
  })
  return Def.fragment((h, model: Model) => {
    const entering = model.phase === "entry" || model.phase === "sending"
    const confirmed = model.phase === "confirmed"
    return card(h, {
      className: `w-full max-w-sm ${h.props.className ?? ""}`
    }).children(
      cardHeader(h).children(
        cardTitle(h)
          .attr("class", "text-xl leading-7 font-medium")
          .children(copy.verifyEmail),
        !entering &&
          !confirmed &&
          h.p
            .attr("role", "status")
            .class("text-sm text-muted-foreground")
            .children(
              labels.codeSentTo.replace("{{email}}", () =>
                Redacted.value(model.email)
              )
            )
      ),
      cardContent(h)
        .class("grid gap-4")
        .children(
          confirmed
            ? h.p.attr("role", "status").children(labels.emailVerified)
            : entryForm(h, model),
          entering &&
            h.p
              .class(
                "justify-self-center text-center text-sm leading-normal text-muted-foreground"
              )
              .children(
                copy.alreadyVerifiedYourEmail,
                " ",
                h.a
                  .attr("href", h.props.signInHref ?? "/auth/sign-in")
                  .class("underline underline-offset-4 hover:text-primary")
                  .children(copy.signIn)
              )
        )
    )
  })
}
