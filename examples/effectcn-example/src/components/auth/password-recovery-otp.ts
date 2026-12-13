import {
  type CaptchaBinding,
  RequestPasswordResetOtp,
  RequestPasswordResetOtpOutcome,
  ResetPasswordOtp,
  ResetPasswordOtpOutcome,
  validateEmailAddress
} from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Field } from "effect/ui/kit"
import { Array, Option, Redacted, Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"
import { FieldLabel, FieldRoot } from "#ui/field"
import { InputGroup, inputVariants } from "#ui/input"

const privateText = Schema.Redacted(Schema.String)

const legacy = {
  Requested: { email: privateText },
  ResetSubmitted: {
    email: privateText,
    code: privateText,
    password: privateText
  },
  RequestSettled: { outcome: RequestPasswordResetOtpOutcome },
  ResetSettled: { outcome: ResetPasswordOtpOutcome },
  ReturnedToRequest: {},
  ToggledPassword: {},
  Edited: {}
}
export const PasswordRecoveryOtpMessage = UiSchema.TaggedEnum(legacy)

export const PasswordRecoveryOtpEvent = UiSchema.TaggedEnum({
  PasswordReset: {}
})

const message = UiSchema.TaggedEnum({
  ...legacy,
  RequestedCode: legacy.Requested,
  SubmittedReset: legacy.ResetSubmitted,
  SettledCodeRequest: legacy.RequestSettled,
  SettledReset: legacy.ResetSettled,
  EditedRecoveryFields: {}
})

const issue = {
  email: "Enter a valid email address.",
  code: "Enter all six digits of the recovery code.",
  short: "Use at least 8 characters.",
  long: "Use no more than 128 characters.",
  request: "Could not confirm the code request.",
  reset: "Could not confirm password reset."
} as const
const controls = [
  { name: "email", label: "Email", type: "email", autocomplete: "email" },
  {
    name: "code",
    label: "Recovery code",
    type: "text",
    autocomplete: "one-time-code"
  },
  {
    name: "password",
    label: "New password",
    type: "password",
    autocomplete: "new-password"
  }
] as const

const invalidEmail = (email: Redacted.Redacted) =>
  globalThis.Boolean(
    validateEmailAddress(Redacted.value(email).trim(), {
      requiredMessage: issue.email,
      invalidMessage: issue.email
    })
  )

const RequestIssue = Schema.Literals(["email", "request"])
const ResetIssue = Schema.Literals(["email", "code", "short", "long", "reset"])

function resetIssue({
  email,
  code,
  password
}: {
  readonly email: Redacted.Redacted
  readonly code: Redacted.Redacted
  readonly password: Redacted.Redacted
}): Option.Option<typeof ResetIssue.Type> {
  if (invalidEmail(email)) {
    return Option.some("email")
  }

  if (!/^\d{6}$/u.test(Redacted.value(code))) {
    return Option.some("code")
  }

  const length = Redacted.value(password).length
  if (length < 8) {
    return Option.some("short")
  }
  if (length > 128) {
    return Option.some("long")
  }

  return Option.none()
}

const Phase = UiSchema.TaggedEnum({
  Request: { maybeIssue: Schema.Option(RequestIssue) },
  Requesting: {},
  Reset: { visible: Schema.Boolean, maybeIssue: Schema.Option(ResetIssue) },
  Resetting: {},
  Complete: {}
})

const Def = Html.component({
  name: "PasswordRecoveryOtp",
  props: Schema.Struct({
    signInHref: Schema.optional(Schema.NullOr(Schema.String))
  }),
  model: Schema.Struct({ phase: Phase }),
  message,
  events: PasswordRecoveryOtpEvent,
  restore: false
})

const request = Def.update("RequestedCode", ($, { email }) => {
  if (!Phase.is("Request")($.model.phase)) {
    return $.model
  }

  if (invalidEmail(email)) {
    return $.evolve({
      phase: Phase.Request({ maybeIssue: Option.some("email") })
    })
  }

  return $.evolve({ phase: Phase.Requesting() }).run(
    RequestPasswordResetOtp.make({ email }).pipe(
      Command.map((outcome) => message.SettledCodeRequest({ outcome }))
    )
  )
})

const requestSettled = Def.update("SettledCodeRequest", ($, { outcome }) => {
  if (!Phase.is("Requesting")($.model.phase)) {
    return $.model
  }

  return outcome === "acknowledged"
    ? $.evolve({
        phase: Phase.Reset({ visible: false, maybeIssue: Option.none() })
      })
    : $.evolve({ phase: Phase.Request({ maybeIssue: Option.some("request") }) })
})

const submitReset = Def.update(
  "SubmittedReset",
  ($, { email, code, password }) => {
    const { phase } = $.model
    if (!Phase.is("Reset")(phase)) {
      return $.model
    }

    const maybeNextIssue = resetIssue({ email, code, password })
    if (Option.isSome(maybeNextIssue)) {
      return $.evolve({
        phase: Phase.Reset({
          visible: phase.visible,
          maybeIssue: maybeNextIssue
        })
      })
    }

    return $.evolve({ phase: Phase.Resetting() }).run(
      ResetPasswordOtp.make({ email, code, password }).pipe(
        Command.map((outcome) => message.SettledReset({ outcome }))
      )
    )
  }
)

const resetSettled = Def.update("SettledReset", ($, { outcome }) => {
  if (!Phase.is("Resetting")($.model.phase)) {
    return $.model
  }

  return outcome === "reset"
    ? $.evolve({ phase: Phase.Complete() }).emit(
        PasswordRecoveryOtpEvent.PasswordReset()
      )
    : $.evolve({
        phase: Phase.Reset({ visible: false, maybeIssue: Option.some("reset") })
      })
})

const edit = Def.update("EditedRecoveryFields", ($) => {
  const { phase } = $.model
  return Phase.match(phase, {
    Request: ({ maybeIssue }) =>
      Option.isNone(maybeIssue)
        ? $.model
        : $.evolve({ phase: Phase.Request({ maybeIssue: Option.none() }) }),

    Requesting: () => $.model,

    Reset: ({ visible, maybeIssue }) =>
      Option.isNone(maybeIssue)
        ? $.model
        : $.evolve({
            phase: Phase.Reset({ visible, maybeIssue: Option.none() })
          }),

    Resetting: () => $.model,

    Complete: () => $.model
  })
})

const recoveryForm = Def.fragment(
  (
    h,
    {
      captcha,
      resetStep,
      pending,
      visible,
      maybeIssue
    }: {
      readonly captcha: CaptchaBinding | undefined
      readonly resetStep: boolean
      readonly pending: boolean
      readonly visible: boolean
      readonly maybeIssue: Option.Option<keyof typeof issue>
    }
  ) => {
    const problem = Option.getOrUndefined(maybeIssue)
    const toggleLabel = visible ? "Hide password" : "Show password"

    return (
      h.form
        .attrs({
          method: "post",
          novalidate: "",
          "aria-label": "Password recovery",
          "aria-busy": pending ? "true" : undefined
        })
        .class("grid gap-4")
        // Keep the email control mounted across stages. Redact DOM values on submit only.
        .on(
          "submit",
          ({ fields }) => {
            const email = Redacted.make(fields["email"] ?? "")

            return resetStep
              ? message.SubmittedReset({
                  email,
                  code: Redacted.make(fields["code"] ?? ""),
                  password: Redacted.make(fields["password"] ?? "")
                })
              : message.RequestedCode({ email })
          },
          { preventDefault: "always" }
        )
        .children(
          ...Array.map(
            resetStep ? controls : Array.take(controls, 1),
            ({ name, label, type, autocomplete }) =>
              Field(h, {
                key: name,
                props: {
                  disabled: pending,
                  invalid:
                    name === problem ||
                    (name === "password" &&
                      (problem === "short" || problem === "long"))
                },
                view: (field) => {
                  const control = field
                    .control(h.input)
                    .attrs({
                      name,
                      type: name === "password" && visible ? "text" : type,
                      autocomplete,
                      required: "",
                      inputmode: name === "code" ? "numeric" : undefined,
                      pattern: name === "code" ? "[0-9]{6}" : undefined,
                      minlength: name === "password" ? "8" : undefined,
                      spellcheck: "false",
                      autocapitalize: "none"
                    })
                    .class(inputVariants())
                    .on("input", () => message.EditedRecoveryFields())

                  const toggleText = visible ? "Hide" : "Show"

                  return FieldRoot(h, field).children(
                    FieldLabel(h, field).children(label),
                    name === "password"
                      ? InputGroup(h).children(
                          control,
                          Button(h, {
                            variant: "ghost",
                            size: "sm",
                            class: "mr-1",
                            props: { type: "button", disabled: pending },
                            onPress: message.ToggledPassword()
                          })
                            .attr("aria-label", toggleLabel)
                            .children(toggleText)
                        )
                      : control
                  )
                }
              })
          ),
          h.p
            .attr("role", "alert")
            .class(problem ? "text-sm text-destructive" : "sr-only")
            .children(problem ? issue[problem] : ""),
          captcha &&
            h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
          Button(h, {
            props: { type: "submit", disabled: pending }
          })
            .attr("data-loading", pending ? "" : undefined)
            .children(resetStep ? "Reset Password" : "Send Code"),
          resetStep &&
            Button(h, {
              variant: "outline",
              props: { type: "button", disabled: pending }
            })
              // A synchronous patch can reuse this node as the submit button.
              .on("click", message.ReturnedToRequest(), {
                preventDefault: "always"
              })
              .children("Request another code")
        )
    )
  }
)

const statusText = Phase.match({
  Request: () => "Request a code to reset your password.",
  Requesting: () => "Requesting a code…",
  Reset: () => "If a code was sent, enter it below.",
  Resetting: () => "Resetting password…",
  Complete: () => "Password reset. Sign in with your new password."
})

export function makePasswordRecoveryOtp(captcha?: CaptchaBinding) {
  return Def.make({
    init: () => ({ phase: Phase.Request({ maybeIssue: Option.none() }) }),
    update: {
      RequestedCode: request,

      SettledCodeRequest: requestSettled,

      SubmittedReset: submitReset,

      SettledReset: resetSettled,

      ReturnedToRequest: ($) =>
        Phase.is("Reset")($.model.phase)
          ? $.evolve({ phase: Phase.Request({ maybeIssue: Option.none() }) })
          : $.model,

      ToggledPassword: ($) => {
        const { phase } = $.model
        return Phase.is("Reset")(phase)
          ? $.evolve({
              phase: Phase.Reset({
                visible: !phase.visible,
                maybeIssue: phase.maybeIssue
              })
            })
          : $.model
      },

      EditedRecoveryFields: edit,

      Requested: ($, { email }) => request($, message.RequestedCode({ email })),

      RequestSettled: ($, { outcome }) =>
        requestSettled($, message.SettledCodeRequest({ outcome })),

      ResetSubmitted: ($, { email, code, password }) =>
        submitReset($, message.SubmittedReset({ email, code, password })),

      ResetSettled: ($, { outcome }) =>
        resetSettled($, message.SettledReset({ outcome })),

      Edited: ($) => edit($, message.EditedRecoveryFields())
    },
    view: (h, { phase }) => {
      const { signInHref } = h.props
      const pending =
        Phase.is("Requesting")(phase) || Phase.is("Resetting")(phase)
      const resetStep = Phase.is("Reset")(phase) || Phase.is("Resetting")(phase)
      const maybeIssue =
        Phase.is("Request")(phase) || Phase.is("Reset")(phase)
          ? phase.maybeIssue
          : Option.none()
      const visible = Phase.is("Reset")(phase) && phase.visible

      return card(h, { className: "w-full max-w-sm" }).children(
        cardHeader(h).children(
          cardTitle(h).children(
            Phase.is("Request")(phase) || Phase.is("Requesting")(phase)
              ? "Forgot Password"
              : "Reset Password"
          )
        ),
        cardContent(h)
          .class("grid gap-4")
          .children(
            h.p
              .attr("role", "status")
              .class("text-sm text-muted-foreground")
              .children(statusText(phase)),
            !Phase.is("Complete")(phase) &&
              recoveryForm(h, {
                captcha,
                resetStep,
                pending,
                visible,
                maybeIssue
              }),
            signInHref !== undefined &&
              h.p
                .class("text-center text-sm text-muted-foreground")
                .children(
                  pending || signInHref === null
                    ? h.span.children("Sign In")
                    : h.a
                        .attr("href", signInHref)
                        .class(
                          "underline underline-offset-4 hover:text-primary"
                        )
                        .children("Sign In")
                )
          )
      )
    }
  })
}

export const PasswordRecoveryOtp = makePasswordRecoveryOtp()
