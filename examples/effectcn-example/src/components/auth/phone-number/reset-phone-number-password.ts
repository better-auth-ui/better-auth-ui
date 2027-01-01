import {
  AuthSettings,
  type PhoneNumberOptions,
  readPhoneNumberOptions,
  ResetPhoneNumberPassword,
  ResetPhoneNumberPasswordOutcome,
  validateStringLength
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { OTPField } from "effect/ui/kit"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import { renderPasswordStrengthMeter } from "../password-strength-meter"
import {
  initialPhoneNumberValue,
  internationalPhoneField
} from "./international-phone-field"
import {
  isNormalizedNumber,
  privateText,
  PrivatePhoneDraft
} from "./phone-password-continuation"

export const ResetPhoneNumberPasswordEvent = UiSchema.TaggedEnum({
  PasswordReset: {}
})
export const ResetPhoneNumberPasswordMessage = UiSchema.TaggedEnum({
  EditedPhone: { draft: PrivatePhoneDraft },
  EditedCode: { code: privateText },
  ToggledPassword: {},
  SubmittedReset: {
    otp: privateText,
    password: privateText,
    confirmation: privateText
  },
  SettledReset: { outcome: ResetPhoneNumberPasswordOutcome }
})
const Message = ResetPhoneNumberPasswordMessage
const Def = Html.component({
  name: "ResetPhoneNumberPassword",
  props: Schema.Struct({ phoneNumber: Schema.optional(privateText) }),
  model: Schema.Struct({
    draft: PrivatePhoneDraft,
    code: privateText,
    phase: Schema.Literals(["editing", "pending", "reset"]),
    visible: Schema.Boolean,
    error: Schema.String
  }),
  events: ResetPhoneNumberPasswordEvent,
  message: Message,
  restore: false
})

function storedNumber(props: typeof Def.props.Type) {
  const value = props.phoneNumber && Redacted.value(props.phoneNumber)
  return value && isNormalizedNumber(value) ? value : undefined
}

type PasswordPolicy = {
  readonly minLength?: number
  readonly maxLength?: number
  readonly confirmPassword?: boolean
}

export function makeResetPhoneNumberPassword(
  options: PhoneNumberOptions,
  {
    copy,
    strengthMeter,
    minLength = 8,
    maxLength = 128,
    confirmPassword = false
  }: PasswordPolicy & {
    readonly copy: AuthSettings["Service"]["localization"]["auth"]
    readonly strengthMeter: boolean
  }
) {
  const labels = options.localization
  const codeField = Def.fragment((h, model: typeof Def.model.Type) =>
    h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("otp")).children(labels.phoneCode),
      OTPField(h, {
        props: {
          id: h.id("otp"),
          name: "otp",
          length: options.otpLength,
          value: model.code,
          disabled: model.phase !== "editing"
        },
        onEmit: {
          Updated: ({ value }) => Message.EditedCode({ code: value }),
          Completed: ({ value }) => Message.EditedCode({ code: value }),
          Rejected: () => undefined
        },
        view: (field) =>
          field
            .root(
              h.div.attr("aria-label", labels.phoneCode).class("flex gap-1")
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
  const passwordFields = Def.fragment((h, model: typeof Def.model.Type) => {
    const disabled = model.phase !== "editing"
    const toggleLabel = model.visible ? copy.hidePassword : copy.showPassword
    return h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("password")).children(copy.newPassword),
      h.div.class("flex gap-1").children(
        h.input
          .id(h.id("password"))
          .attrs({
            type: model.visible ? "text" : "password",
            name: "password",
            autocomplete: "new-password",
            required: "",
            placeholder: copy.newPasswordPlaceholder
          })
          .disabled(disabled)
          .class(inputVariants()),
        Button(h, {
          variant: "ghost",
          props: { type: "button", disabled },
          onPress: Message.ToggledPassword()
        }).children(toggleLabel)
      ),
      strengthMeter && renderPasswordStrengthMeter(h, copy, minLength),
      confirmPassword &&
        h.label.class("grid gap-2").children(
          copy.confirmPassword,
          h.input
            .attrs({
              name: "confirmation",
              type: "password",
              required: "",
              autocomplete: "new-password",
              placeholder: copy.confirmPasswordPlaceholder
            })
            .class(inputVariants())
            .disabled(disabled)
        )
    )
  })
  return Def.make({
    init: () => ({
      phase: "editing",
      draft: Redacted.make(initialPhoneNumberValue(options)),
      visible: false,
      code: Redacted.make(""),
      error: ""
    }),
    update: {
      EditedPhone: ($, { draft }) =>
        $.model.phase === "editing" ? $.evolve({ draft, error: "" }) : $,

      EditedCode: ($, { code }) =>
        $.model.phase === "editing" ? $.evolve({ code, error: "" }) : $,

      ToggledPassword: ($) =>
        $.model.phase === "editing"
          ? $.evolve({ visible: !$.model.visible })
          : $,

      SubmittedReset: ($, { otp, password, confirmation }) => {
        if ($.model.phase !== "editing") return $
        const draft = Redacted.value($.model.draft)
        const number = storedNumber($.props) ?? (draft.isValid && draft.e164)
        if (!number) return $.evolve({ error: labels.invalidPhoneNumber })
        const code = Redacted.value(otp)
        if (code.length !== options.otpLength || !/^\d+$/u.test(code))
          return $.evolve({
            error: labels.codeLengthMismatch.replace(
              "{{length}}",
              String(options.otpLength)
            )
          })
        const value = Redacted.value(password)
        const error = validateStringLength(value, {
          minLength,
          maxLength,
          minLengthMessage: copy.tooShort.replace("{{min}}", String(minLength)),
          maxLengthMessage: copy.tooLong.replace("{{max}}", String(maxLength)),
          requiredMessage: copy.fieldRequired
        })
        if (error) return $.evolve({ error: error.message })
        if (confirmPassword && Redacted.value(confirmation) !== value)
          return $.evolve({ error: copy.passwordsDoNotMatch })
        return $.evolve({ phase: "pending", visible: false, error: "" }).run(
          ResetPhoneNumberPassword.make({
            phoneNumber: Redacted.make(number),
            otp,
            newPassword: password
          }).pipe(Command.map((outcome) => Message.SettledReset({ outcome })))
        )
      },

      SettledReset: ($, { outcome }) => {
        if ($.model.phase !== "pending") return $
        if (outcome !== "reset")
          return $.evolve({
            phase: "editing",
            code: Redacted.make(""),
            error: "Could not confirm the password reset. Try again."
          })
        return $.evolve({
          phase: "reset",
          draft: Redacted.make(initialPhoneNumberValue(options)),
          code: Redacted.make("")
        }).emit(ResetPhoneNumberPasswordEvent.PasswordReset())
      }
    },
    view: (h, model) => {
      const number = storedNumber(h.props)
      const pending = model.phase === "pending"
      return card(h, { className: "w-full max-w-sm" }).children(
        cardHeader(h).children(
          cardTitle(h).children(labels.resetPassword),
          number &&
            model.phase !== "reset" &&
            h.p
              .class("text-sm text-muted-foreground")
              .children(`${labels.phoneNumber}: ${number}`)
        ),
        cardContent(h).children(
          model.phase === "reset"
            ? h.p.attr("role", "status").children(copy.passwordResetSuccess)
            : h.form
                .class("grid gap-4")
                .attrs({
                  method: "post",
                  novalidate: "",
                  "aria-busy": pending ? "true" : "false"
                })
                .on(
                  "submit",
                  ({ fields }) =>
                    Message.SubmittedReset({
                      otp: Redacted.make(fields["otp"] ?? ""),
                      password: Redacted.make(fields["password"] ?? ""),
                      confirmation: Redacted.make(fields["confirmation"] ?? "")
                    }),
                  { preventDefault: "always" }
                )
                .children(
                  !number &&
                    internationalPhoneField(h, {
                      ...options,
                      disabled: pending,
                      value: Redacted.value(model.draft),
                      onChange: (value) =>
                        Message.EditedPhone({ draft: Redacted.make(value) }),
                      countryLabel: labels.country,
                      phoneLabel: labels.phoneNumber,
                      placeholder: labels.phoneNumberPlaceholder,
                      error:
                        model.error === labels.invalidPhoneNumber
                          ? model.error
                          : undefined
                    }),
                  codeField(h, model),
                  passwordFields(h, model),
                  model.error &&
                    (number || model.error !== labels.invalidPhoneNumber) &&
                    h.p.attr("role", "alert").children(model.error),
                  Button(h, {
                    props: { type: "submit", disabled: pending }
                  }).children(labels.resetPassword)
                )
        )
      )
    }
  })
}

export const resetPhoneNumberPasswordFromSettings = Effect.map(
  AuthSettings,
  (settings) =>
    readPhoneNumberOptions(settings).pipe(
      Option.filter((options) => options.passwordReset),
      Option.map((options) =>
        makeResetPhoneNumberPassword(options, {
          copy: settings.localization.auth,
          strengthMeter: settings.emailAndPassword?.strengthMeter !== false
        })
      )
    )
)
