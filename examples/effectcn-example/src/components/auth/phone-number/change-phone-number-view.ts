import type { PhoneNumberOptions } from "@better-auth-ui/effect-ui"
import { Array, Redacted } from "effect"
import { AlertDialog, DialogEvents, OTPField } from "effect/ui/kit"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent, cardFooter } from "../../ui/card"
import { internationalPhoneField } from "./international-phone-field"
import {
  Def,
  ChangePhoneNumberMessage as Message,
  Phase,
  validCode
} from "./change-phone-number-definition"

export function changePhoneNumberView(options: PhoneNumberOptions) {
  const labels = options.localization
  const otp = Def.fragment(
    (h, p: Extract<typeof Phase.Type, { _tag: "Challenge" | "Verifying" }>) =>
      h.div.class("grid gap-2").children(
        h.p
          .class("text-sm text-muted-foreground")
          .children(
            labels.codeSentTo.replace(
              "{{phoneNumber}}",
              Redacted.value(p.draft).display
            )
          ),
        h.label.attr("for", h.id("otp")).children(labels.phoneCode),
        OTPField(h, {
          props: {
            id: h.id("otp"),
            name: "otp",
            value: Phase.is("Challenge")(p) ? p.code : Redacted.make(""),
            length: options.otpLength,
            disabled: Phase.is("Verifying")(p)
          },
          onEmit: {
            Updated: ({ value }) => Message.EditedCode({ code: value }),
            Completed: ({ value }) => Message.EditedCode({ code: value }),
            Rejected: () => undefined
          },
          view: (field) =>
            field
              .root(
                h.div.class("flex gap-1").attr("aria-label", labels.phoneCode)
              )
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
  const removal = Def.fragment((h, p: typeof Phase.Type) => {
    const pending = Phase.is("Removing")(p)
    const open = pending || Phase.is("Confirming")(p)
    return AlertDialog(h, {
      props: { open, triggerId: h.id("remove") },
      onEmit: (event) =>
        DialogEvents.is("RequestedClose")(event)
          ? Message.Cancelled()
          : undefined,
      view: (dialog) =>
        h.div.children(
          dialog
            .finalFocus(
              Button(h, {
                variant: "outline",
                size: "sm",
                props: { type: "button", disabled: !Phase.is("Editing")(p) },
                onPress: Message.OpenedRemoval()
              }).id(h.id("remove"))
            )
            .children(labels.removePhoneNumber),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("fixed inset-0 bg-black/50")),
            dialog
              .viewport(h.div.class("fixed inset-0 grid place-items-center"))
              .children(
                dialog
                  .popup(
                    h.div.class(
                      "relative grid w-[min(28rem,calc(100%-2rem))] gap-4 rounded-xl border bg-card p-5 shadow-xl"
                    )
                  )
                  .children(
                    dialog
                      .title(h.h3.class("font-semibold"))
                      .children(labels.removePhoneNumberTitle),
                    dialog
                      .description(h.p.class("text-sm text-muted-foreground"))
                      .children(labels.removePhoneNumberDescription),
                    h.div.class("flex justify-end gap-2").children(
                      dialog
                        .initialFocus(
                          Button(h, {
                            variant: "outline",
                            props: { type: "button", disabled: pending },
                            onPress: Message.Cancelled()
                          })
                        )
                        .children(labels.cancel),
                      Button(h, {
                        variant: "destructive",
                        loading: pending,
                        props: { type: "button", disabled: pending },
                        onPress: Message.ConfirmedRemoval()
                      }).children(labels.removePhoneNumber)
                    )
                  )
              )
          )
        )
    })
  })
  return Def.view((h, model) => {
    const p = model.phase
    const challenge = Phase.is("Challenge")(p) || Phase.is("Verifying")(p)
    const editing = Phase.is("Editing")(p)
    const busy =
      Phase.is("Loading")(p) ||
      Phase.is("Verifying")(p) ||
      Phase.is("Sending")(p) ||
      Phase.is("Removing")(p)
    return h.div.class(h.props.className).children(
      h.h2
        .class("mb-3 text-sm font-semibold")
        .children(labels.changePhoneNumber),
      h.form
        .attrs({
          method: "post",
          novalidate: "",
          "aria-label": labels.changePhoneNumber,
          "aria-busy": busy ? "true" : "false"
        })
        .on("submit", Message.Submitted(), { preventDefault: "always" })
        .children(
          card(h).children(
            cardContent(h)
              .class("flex flex-col gap-6")
              .children(
                Phase.is("Loading")(p) &&
                  h.div.class("h-14 animate-pulse rounded bg-muted"),
                challenge && otp(h, p),
                !challenge &&
                  "draft" in p &&
                  internationalPhoneField(h, {
                    ...options,
                    value: Redacted.value(p.draft),
                    disabled: !editing,
                    phoneLabel: labels.phoneNumber,
                    countryLabel: labels.country,
                    placeholder: labels.phoneNumberPlaceholder,
                    error:
                      model.error === labels.invalidPhoneNumber
                        ? model.error
                        : undefined,
                    onChange: (value) =>
                      Message.EditedPhone({ draft: Redacted.make(value) })
                  }),
                model.error &&
                  model.error !== labels.invalidPhoneNumber &&
                  h.p.attr("role", "alert").children(model.error),
                model.status &&
                  h.p.attr("role", "status").children(model.status)
              ),
            cardFooter(h)
              .class("gap-3")
              .children(
                challenge &&
                  Button(h, {
                    size: "sm",
                    variant: "outline",
                    props: { type: "button", disabled: busy },
                    onPress: Message.Cancelled()
                  }).children(labels.cancel),
                Button(h, {
                  size: "sm",
                  loading: Phase.is("Sending")(p) || Phase.is("Verifying")(p),
                  props: {
                    type: "submit",
                    disabled:
                      !editing &&
                      !(
                        Phase.is("Challenge")(p) &&
                        validCode(Redacted.value(p.code), options.otpLength)
                      )
                  }
                }).children(
                  challenge ? labels.verifyCode : labels.updatePhoneNumber
                ),
                !challenge &&
                  "current" in p &&
                  p.current !== null &&
                  removal(h, p),
                Phase.is("Unavailable")(p) &&
                  Button(h, {
                    variant: "outline",
                    props: { type: "button" },
                    onPress: Message.RetriedRead()
                  }).children(h.props.retryLabel ?? "Try again")
              )
          )
        )
    )
  })
}
