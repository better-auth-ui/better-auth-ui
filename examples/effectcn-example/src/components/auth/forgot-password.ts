import {
  type CaptchaBinding,
  RequestPasswordReset,
  RequestPasswordResetOutcome,
  validateEmailAddress
} from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Field } from "effect/ui/kit"
import { Match, Redacted, Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"
import { FieldError as FieldIssue, FieldLabel, FieldRoot } from "#ui/field"
import { inputVariants } from "#ui/input"
import { renderResetLinkSentCard } from "./reset-link-sent"

const emailIssue = "Enter a valid email address."
const legacy = {
  Requested: { email: Schema.Redacted(Schema.String) },
  RequestSettled: { outcome: RequestPasswordResetOutcome },
  Edited: {},
  ReturnedToRequest: {},
  SignInSelected: {}
}
export const ForgotPasswordMessage = UiSchema.TaggedEnum(legacy)

export const ForgotPasswordEvent = UiSchema.TaggedEnum({ SignInRequested: {} })

const message = UiSchema.TaggedEnum({
  ...legacy,
  RequestedResetLink: legacy.Requested,
  SettledResetLinkRequest: legacy.RequestSettled,
  EditedEmail: {},
  SelectedSignIn: {}
})

const Phase = UiSchema.TaggedEnum({
  Ready: { invalidEmail: Schema.Boolean },
  Pending: {},
  Acknowledged: {},
  Unconfirmed: {}
})
const ready = () => Phase.Ready({ invalidEmail: false })

const Def = Html.component({
  name: "ForgotPassword",
  props: Schema.Struct({}),
  model: Schema.Struct({ phase: Phase }),
  message,
  events: ForgotPasswordEvent,
  restore: false
})

const request = Def.update("RequestedResetLink", ($, { email }) => {
  const { phase } = $.model
  if (Phase.is("Pending")(phase) || Phase.is("Acknowledged")(phase)) {
    return $.model
  }

  const invalidEmail = validateEmailAddress(Redacted.value(email).trim(), {
    requiredMessage: emailIssue,
    invalidMessage: emailIssue
  })
  if (invalidEmail) {
    return $.evolve({ phase: Phase.Ready({ invalidEmail: true }) })
  }

  return $.evolve({ phase: Phase.Pending() }).run(
    RequestPasswordReset.make({ email }).pipe(
      Command.map((outcome) => message.SettledResetLinkRequest({ outcome }))
    )
  )
})

const settled = Def.update("SettledResetLinkRequest", ($, { outcome }) => {
  if (!Phase.is("Pending")($.model.phase)) {
    return $.model
  }

  return Match.value(outcome).pipe(
    Match.when("acknowledged", () => $.evolve({ phase: Phase.Acknowledged() })),
    Match.when("unconfirmed", () => $.evolve({ phase: Phase.Unconfirmed() })),
    Match.exhaustive
  )
})

const edit = Def.update("EditedEmail", ($) => {
  const { phase } = $.model
  return Phase.is("Unconfirmed")(phase) ||
    (Phase.is("Ready")(phase) && phase.invalidEmail)
    ? $.evolve({ phase: ready() })
    : $.model
})

const signIn = Def.update("SelectedSignIn", ($) =>
  Phase.is("Pending")($.model.phase)
    ? $.model
    : $.set($.model).emit(ForgotPasswordEvent.SignInRequested())
)

const requestForm = Def.fragment(
  (
    h,
    {
      captcha,
      pending,
      invalidEmail,
      unconfirmed
    }: {
      readonly captcha: CaptchaBinding | undefined
      readonly pending: boolean
      readonly invalidEmail: boolean
      readonly unconfirmed: boolean
    }
  ) =>
    card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h).children(cardTitle(h).children("Forgot Password")),
      cardContent(h)
        .class("grid gap-4")
        .children(
          h.p
            .attr("role", "status")
            .class("text-sm text-muted-foreground")
            .children(
              pending
                ? "Requesting a reset link…"
                : "Enter your email to request a reset link."
            ),
          h.form
            .attrs({
              method: "post",
              novalidate: "",
              "aria-label": "Password recovery by link",
              "aria-busy": pending ? "true" : undefined
            })
            .class("grid gap-4")
            .on(
              "submit",
              ({ fields }) =>
                message.RequestedResetLink({
                  email: Redacted.make(fields["email"] ?? "")
                }),
              { preventDefault: "always" }
            )
            .children(
              Field(h, {
                props: { disabled: pending, invalid: invalidEmail },
                view: (field) =>
                  FieldRoot(h, field).children(
                    FieldLabel(h, field).children("Email"),
                    field
                      .control(h.input)
                      .attrs({
                        name: "email",
                        type: "email",
                        autocomplete: "email",
                        required: "",
                        spellcheck: "false",
                        autocapitalize: "none"
                      })
                      .class(inputVariants())
                      .on("input", () => message.EditedEmail()),
                    FieldIssue(h, field)?.children(emailIssue)
                  )
              }),
              h.p
                .attr("role", "alert")
                .class(unconfirmed ? "text-sm text-destructive" : "sr-only")
                .children(
                  unconfirmed ? "Could not confirm the reset link request." : ""
                ),
              captcha &&
                h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
              Button(h, { props: { type: "submit", disabled: pending } })
                .attr("data-loading", pending ? "" : undefined)
                .children("Send Reset Link")
            ),
          Button(h, {
            variant: "link",
            props: { type: "button", disabled: pending }
          })
            .on("click", message.SelectedSignIn(), { preventDefault: "always" })
            .children("Sign In")
        )
    )
)

export function makeForgotPassword(captcha?: CaptchaBinding) {
  return Def.make({
    init: () => ({ phase: ready() }),
    update: {
      RequestedResetLink: request,

      SettledResetLinkRequest: settled,

      EditedEmail: edit,

      ReturnedToRequest: ($) =>
        Phase.is("Acknowledged")($.model.phase)
          ? $.evolve({ phase: ready() })
          : $.model,

      SelectedSignIn: signIn,

      Requested: ($, { email }) =>
        request($, message.RequestedResetLink({ email })),

      RequestSettled: ($, { outcome }) =>
        settled($, message.SettledResetLinkRequest({ outcome })),

      Edited: ($) => edit($, message.EditedEmail()),

      SignInSelected: ($) => signIn($, message.SelectedSignIn())
    },
    view: (h, { phase }) =>
      Phase.is("Acknowledged")(phase)
        ? renderResetLinkSentCard(h, {
            returnRequested: message.ReturnedToRequest(),
            signInRequested: message.SelectedSignIn()
          })
        : requestForm(h, {
            captcha,
            pending: Phase.is("Pending")(phase),
            invalidEmail: Phase.is("Ready")(phase) && phase.invalidEmail,
            unconfirmed: Phase.is("Unconfirmed")(phase)
          })
  })
}

export const ForgotPassword = makeForgotPassword()
