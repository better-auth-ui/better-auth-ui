import type { EthereumAction } from "../sign-in-ethereum"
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
  EmailOtpDefinition as Def,
  EmailOtpMessage as Message,
  validEntryCode
} from "./email-otp-entry-definition"

type Model = typeof Def.model.Type

export function emailOtpEntryView(
  options: EmailOtpOptions,
  copy: AuthSettings["Service"]["localization"]["auth"],
  ethereum?: EthereumAction,
  captcha?: CaptchaBinding
) {
  const labels = options.localization
  const emailField = Def.fragment((h, model: Model) =>
    h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("email")).children(copy.email),
      h.input
        .id(h.id("email"))
        .attrs({
          name: "email",
          type: "email",
          autocomplete: "email",
          required: "",
          placeholder: copy.emailPlaceholder,
          value: Redacted.value(model.email),
          "aria-invalid": model.error ? "true" : undefined
        })
        .class(inputVariants())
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
  const providers = Def.fragment((h, busy: boolean) => {
    const items = h.props.socialProviders ?? []
    if (Array.isReadonlyArrayEmpty(items)) {
      return false
    }
    const layout = h.props.socialLayout ?? "auto"
    const classes = {
      horizontal: "flex flex-row",
      grid: "grid grid-cols-2",
      vertical: "flex flex-col",
      auto: "grid sm:grid-flow-col"
    }
    const links = h.div.class("gap-2", classes[layout]).children(
      ...Array.map(items, (item) =>
        h.a
          .attrs({
            href: busy ? undefined : item.href,
            "aria-disabled": busy ? "true" : undefined
          })
          .class("rounded-md border px-3 py-2 text-center text-sm")
          .children(copy.continueWith.replace("{{provider}}", item.name))
      )
    )
    const separator = h.div
      .class("text-center text-xs text-muted-foreground")
      .children(copy.or)
    const section = h.div.class("grid gap-3")
    return h.props.socialPosition === "top"
      ? section.children(links, separator)
      : section.children(separator, links)
  })
  const entryForm = Def.fragment((h, model: Model) => {
    const entering = model.phase === "entry" || model.phase === "sending"
    const busy = model.phase !== "entry" && model.phase !== "challenge"
    return h.form
      .class("grid gap-4")
      .attrs({
        method: "post",
        novalidate: "",
        "aria-label": copy.signIn,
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
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children(model.error),
        captcha && h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
        Button(h, {
          props: {
            type: "submit",
            disabled:
              busy ||
              (!entering &&
                !validEntryCode(Redacted.value(model.code), options.otpLength))
          }
        }).children(entering ? labels.sendCode : labels.verifyCode),
        entering &&
          ethereum?.Button(h, {
            props: { disabled: busy },
            onEmit: { SignedIn: () => Message.ConfirmedEthereum() }
          }),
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
        cardTitle(h).children(copy.signIn),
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
          entering &&
            h.props.socialPosition === "top" &&
            providers(h, model.phase === "sending"),
          confirmed
            ? h.p
                .attr("role", "status")
                .children(copy.callbackGenericSuccessDescription)
            : entryForm(h, model),
          entering &&
            h.props.socialPosition !== "top" &&
            providers(h, model.phase === "sending"),
          !confirmed &&
            h.props.signUpHref &&
            h.p
              .class("text-center text-sm")
              .children(
                copy.needToCreateAnAccount,
                " ",
                h.a
                  .attr("href", h.props.signUpHref)
                  .class("underline")
                  .children(copy.signUp)
              )
        )
    )
  })
}
