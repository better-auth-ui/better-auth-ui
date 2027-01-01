import {
  type CaptchaBinding,
  AuthSettings,
  type EmailOtpOptions,
  readEmailOtpOptions,
  ResetPasswordOtp as ResetCommand,
  ResetPasswordOtpOutcome,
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
  emailIssue,
  normalizedEmail,
  privateText,
  recoveryProps
} from "./email-recovery-fields"

export const ResetPasswordOtpEvent = UiSchema.TaggedEnum({
  PasswordReset: {}
})
export const ResetPasswordOtpMessage = UiSchema.TaggedEnum({
  EditedCode: { code: privateText },
  ToggledPassword: {},
  SubmittedReset: {
    email: privateText,
    otp: privateText,
    password: privateText,
    confirmation: privateText
  },
  SettledReset: { outcome: ResetPasswordOtpOutcome }
})
const Message = ResetPasswordOtpMessage
const Def = Html.component({
  name: "ResetPasswordOtp",
  props: Schema.Struct({
    ...recoveryProps,
    email: Schema.optional(privateText)
  }),
  model: Schema.Struct({
    code: privateText,
    phase: Schema.Literals(["editing", "pending", "reset"]),
    visible: Schema.Boolean,
    error: Schema.String
  }),
  events: ResetPasswordOtpEvent,
  message: Message,
  restore: false
})

type PasswordPolicy = {
  readonly minLength?: number
  readonly maxLength?: number
  readonly confirmPassword?: boolean
}

export function makeResetPasswordOtp(
  options: EmailOtpOptions,
  {
    copy,
    genericError,
    strengthMeter,
    minLength = 8,
    maxLength = 128,
    confirmPassword = false
  }: PasswordPolicy & {
    readonly copy: AuthSettings["Service"]["localization"]["auth"]
    readonly genericError: string
    readonly strengthMeter: boolean
  },
  captcha?: CaptchaBinding
) {
  const labels = options.localization
  const codeField = Def.fragment((h, model: typeof Def.model.Type) =>
    h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("otp")).children(labels.code),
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
      visible: false,
      code: Redacted.make(""),
      error: ""
    }),
    update: {
      EditedCode: ($, { code }) =>
        $.model.phase === "editing" ? $.evolve({ code, error: "" }) : $,

      ToggledPassword: ($) =>
        $.model.phase === "editing"
          ? $.evolve({ visible: !$.model.visible })
          : $,

      SubmittedReset: ($, { email, otp, password, confirmation }) => {
        if ($.model.phase !== "editing") return $
        const nextEmail = normalizedEmail(
          $.props.email && !emailIssue($.props.email, copy)
            ? $.props.email
            : email
        )
        const invalid = emailIssue(nextEmail, copy)
        if (invalid) return $.evolve({ error: invalid })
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
          ResetCommand.make({
            email: nextEmail,
            code: otp,
            password
          }).pipe(Command.map((outcome) => Message.SettledReset({ outcome })))
        )
      },

      SettledReset: ($, { outcome }) => {
        if ($.model.phase !== "pending") return $
        if (outcome !== "reset")
          return $.evolve({
            phase: "editing",
            code: Redacted.make(""),
            error: genericError
          })
        return $.evolve({
          phase: "reset",
          code: Redacted.make("")
        }).emit(ResetPasswordOtpEvent.PasswordReset())
      }
    },
    view: (h, model) => {
      const email =
        h.props.email &&
        !emailIssue(h.props.email, copy) &&
        Redacted.value(h.props.email)
      const pending = model.phase === "pending"
      return card(h, {
        className: `w-full max-w-sm ${h.props.className ?? ""}`
      }).children(
        cardHeader(h).children(
          cardTitle(h).children(copy.resetPassword),
          email &&
            model.phase !== "reset" &&
            h.p
              .class("text-sm text-muted-foreground")
              .children(labels.codeSentTo.replace("{{email}}", () => email))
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
                      email: Redacted.make(fields["email"] ?? ""),
                      otp: model.code,
                      password: Redacted.make(fields["password"] ?? ""),
                      confirmation: Redacted.make(fields["confirmation"] ?? "")
                    }),
                  { preventDefault: "always" }
                )
                .children(
                  !email &&
                    h.label.class("grid gap-2").children(
                      copy.email,
                      h.input
                        .class(inputVariants())
                        .attrs({
                          name: "email",
                          type: "email",
                          autocomplete: "email",
                          required: "",
                          placeholder: copy.emailPlaceholder
                        })
                        .disabled(pending)
                    ),
                  codeField(h, model),
                  passwordFields(h, model),
                  model.error &&
                    h.p.attr("role", "alert").children(model.error),
                  captcha &&
                    h.div
                      .attr("data-slot", "captcha")
                      .onMount(captcha.widget()),
                  Button(h, {
                    props: { type: "submit", disabled: pending }
                  }).children(copy.resetPassword)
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

export const resetPasswordOtpWithCaptcha = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) =>
    readEmailOtpOptions(settings).pipe(
      Option.filter((options) => options.passwordReset),
      Option.map((options) =>
        makeResetPasswordOtp(
          options,
          {
            copy: settings.localization.auth,
            genericError: settings.localization.errors.generic,
            strengthMeter: settings.emailAndPassword?.strengthMeter !== false
          },
          captcha
        )
      )
    )
  )

export const resetPasswordOtpFromSettings = resetPasswordOtpWithCaptcha()
