import {
  AuthSettings,
  type PhoneNumberOptions,
  readPhoneNumberOptions,
  RequestPhoneNumberPasswordReset,
  RequestPhoneNumberPasswordResetOutcome
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import {
  initialPhoneNumberValue,
  internationalPhoneField
} from "./international-phone-field"
import { privateText, PrivatePhoneDraft } from "./phone-password-continuation"

export const ForgotPhoneNumberPasswordEvent = UiSchema.TaggedEnum({
  RequestAcknowledged: { phoneNumber: privateText }
})
const Message = UiSchema.TaggedEnum({
  EditedPhone: { draft: PrivatePhoneDraft },
  SubmittedRequest: {},
  SettledRequest: { outcome: RequestPhoneNumberPasswordResetOutcome }
})
const Def = Html.component({
  name: "ForgotPhoneNumberPassword",
  props: Schema.Struct({ signInHref: Schema.optional(Schema.String) }),
  model: Schema.Struct({
    draft: PrivatePhoneDraft,
    phase: Schema.Literals(["editing", "pending", "acknowledged"]),
    error: Schema.String
  }),
  message: Message,
  events: ForgotPhoneNumberPasswordEvent,
  restore: false
})

function makeForgotPhoneNumberPassword(
  options: PhoneNumberOptions,
  copy: AuthSettings["Service"]["localization"]["auth"]
) {
  const labels = options.localization
  return Def.make({
    init: () => ({
      draft: Redacted.make(initialPhoneNumberValue(options)),
      phase: "editing",
      error: ""
    }),
    update: {
      EditedPhone: ($, { draft }) =>
        $.model.phase === "editing" ? $.evolve({ draft, error: "" }) : $,

      SubmittedRequest: ($) => {
        if ($.model.phase !== "editing") return $
        const value = Redacted.value($.model.draft)
        if (!value.e164 || !value.isValid)
          return $.evolve({ error: labels.invalidPhoneNumber })
        return $.evolve({ phase: "pending", error: "" }).run(
          RequestPhoneNumberPasswordReset.make({
            phoneNumber: Redacted.make(value.e164)
          }).pipe(Command.map((outcome) => Message.SettledRequest({ outcome })))
        )
      },

      SettledRequest: ($, { outcome }) => {
        if ($.model.phase !== "pending") return $
        const number = Redacted.value($.model.draft).e164
        if (!number || outcome !== "acknowledged")
          return $.evolve({
            phase: "editing",
            error: "Could not confirm the code request. Try again."
          })
        return $.evolve({
          phase: "acknowledged",
          draft: Redacted.make(initialPhoneNumberValue(options))
        }).emit(
          ForgotPhoneNumberPasswordEvent.RequestAcknowledged({
            phoneNumber: Redacted.make(number)
          })
        )
      }
    },
    view: (h, model) => {
      const pending = model.phase === "pending"
      return card(h, { className: "w-full max-w-sm" }).children(
        cardHeader(h).children(cardTitle(h).children(labels.forgotPassword)),
        cardContent(h).children(
          model.phase === "acknowledged"
            ? h.p
                .attr("role", "status")
                .children("Recovery request acknowledged.")
            : h.form
                .class("grid gap-4")
                .attrs({
                  method: "post",
                  novalidate: "",
                  "aria-busy": pending ? "true" : "false"
                })
                .on("submit", Message.SubmittedRequest(), {
                  preventDefault: "always"
                })
                .children(
                  internationalPhoneField(h, {
                    ...options,
                    value: Redacted.value(model.draft),
                    disabled: pending,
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
                  Button(h, {
                    props: { type: "submit", disabled: pending }
                  }).children(labels.sendCode)
                ),
          h.props.signInHref &&
            h.p
              .class("mt-4 text-center text-sm")
              .children(
                `${copy.rememberYourPassword} `,
                h.a
                  .attr("href", h.props.signInHref)
                  .class("underline underline-offset-4")
                  .children(copy.signIn)
              )
        )
      )
    }
  })
}

export const forgotPhoneNumberPasswordFromSettings = Effect.map(
  AuthSettings,
  (settings) =>
    readPhoneNumberOptions(settings).pipe(
      Option.filter((options) => options.passwordReset),
      Option.map((options) =>
        makeForgotPhoneNumberPassword(options, settings.localization.auth)
      )
    )
)
