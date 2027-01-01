import { ResetPassword as SdkResetPassword } from "@better-auth-ui/effect-ui"
import { Command, Renderer, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Field } from "effect/ui/kit"
import { Effect, Match, Option, Redacted, Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"
import { FieldError as FieldIssue, FieldLabel, FieldRoot } from "#ui/field"
import { InputGroup, inputVariants } from "#ui/input"

const submitOutcome = Schema.Literals(["invalid", "unconfirmed", "reset"])
const passwordRef = Html.ref("ResetPasswordNewPassword", "input")
const passwordIssue = "Use between 8 and 128 characters."

export class SubmitResetPassword extends Command.Service<SubmitResetPassword>()(
  "kit/SubmitResetPassword",
  { success: submitOutcome }
) {}

/** Bind one private attempt to the host, never to a component prop or message. */
export function resetPasswordViewLayer(capability: Redacted.Redacted) {
  let maybeCapability: Option.Option<Redacted.Redacted> =
    Option.some(capability)
  return SubmitResetPassword.toLayer(
    Effect.gen(function* () {
      const reset = yield* SdkResetPassword

      return () =>
        Effect.gen(function* () {
          const refs = yield* Renderer.Refs
          const maybeInput = yield* refs.lookup(passwordRef)
          if (Option.isNone(maybeInput)) {
            return "unconfirmed" as const
          }

          const { value: input } = maybeInput
          const password = input.value
          input.value = ""

          if (Option.isNone(maybeCapability)) {
            return "unconfirmed" as const
          }

          if (password.length < 8 || password.length > 128) {
            return "invalid" as const
          }

          const { value: token } = maybeCapability
          maybeCapability = Option.none()

          return yield* reset({ token, newPassword: Redacted.make(password) })
        })
    })
  )
}

export const ResetPasswordMessage = UiSchema.TaggedEnum({
  Submitted: {},
  ToggledVisibility: {},
  Settled: { outcome: submitOutcome }
})

export const ResetPasswordEvent = UiSchema.TaggedEnum({ PasswordReset: {} })

const message = ResetPasswordMessage

const Phase = UiSchema.TaggedEnum({
  Editing: { visible: Schema.Boolean, invalid: Schema.Boolean },
  Pending: {},
  Unconfirmed: {},
  Reset: {}
})

const Def = Html.component({
  name: "ResetPassword",
  props: Schema.Struct({ available: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({ phase: Phase }),
  message,
  events: ResetPasswordEvent,
  restore: false
})

const resetForm = Def.fragment(
  (
    h,
    {
      visible,
      invalid,
      pending
    }: {
      readonly visible: boolean
      readonly invalid: boolean
      readonly pending: boolean
    }
  ) => {
    const actionLabel = visible ? "Hide password" : "Show password"

    return h.form
      .attrs({
        method: "post",
        novalidate: "",
        "aria-label": "Reset password",
        "aria-busy": pending ? "true" : undefined
      })
      .class("grid gap-4")
      .on("submit", message.Submitted(), { preventDefault: "always" })
      .children(
        Field(h, {
          props: { disabled: pending, invalid },
          view: (field) =>
            FieldRoot(h, field).children(
              FieldLabel(h, field).children("New password"),
              InputGroup(h).children(
                // No name or input handler: the framework submit payload has no password.
                field
                  .control(h.input.ref(passwordRef))
                  .attrs({
                    type: visible ? "text" : "password",
                    autocomplete: "new-password",
                    required: "",
                    spellcheck: "false",
                    autocorrect: "off",
                    autocapitalize: "none"
                  })
                  .class(inputVariants()),
                Button(h, {
                  variant: "ghost",
                  size: "sm",
                  class: "mr-1",
                  props: { type: "button", disabled: pending },
                  onPress: message.ToggledVisibility()
                })
                  .attr("aria-label", actionLabel)
                  .children(visible ? "Hide" : "Show")
              ),
              FieldIssue(h, field)?.children(passwordIssue)
            )
        }),
        Button(h, { props: { type: "submit", disabled: pending } })
          .attr("data-loading", pending ? "" : undefined)
          .children("Reset Password")
      )
  }
)

const resetStatus = Def.fragment(
  (h, { alert, text }: { readonly alert: boolean; readonly text: string }) =>
    h.p
      .attr("role", alert ? "alert" : "status")
      .class("text-sm text-muted-foreground")
      .children(text)
)

const resetBody = Def.fragment((h, phase: typeof Phase.Type) => {
  if (!h.props.available) {
    return resetStatus(h, {
      alert: Phase.is("Unconfirmed")(phase),
      text: "Password reset is unavailable."
    })
  }

  return Phase.match(phase, {
    Editing: ({ visible, invalid }) =>
      resetForm(h, { visible, invalid, pending: false }),
    Pending: () =>
      resetForm(h, { visible: false, invalid: false, pending: true }),
    Unconfirmed: () =>
      resetStatus(h, {
        alert: true,
        text: "Could not confirm the password reset."
      }),
    Reset: () => resetStatus(h, { alert: false, text: "Password reset." })
  })
})

export const ResetPassword = Def.make({
  init: () => ({ phase: Phase.Editing({ visible: false, invalid: false }) }),
  update: {
    Submitted: ($) =>
      $.props.available && Phase.is("Editing")($.model.phase)
        ? $.evolve({ phase: Phase.Pending() }).run(
            SubmitResetPassword.make().pipe(
              Command.map((outcome) => message.Settled({ outcome }))
            )
          )
        : $.model,

    ToggledVisibility: ($) => {
      const { phase } = $.model
      return $.props.available && Phase.is("Editing")(phase)
        ? $.evolve({
            phase: Phase.Editing({
              visible: !phase.visible,
              invalid: phase.invalid
            })
          })
        : $.model
    },

    Settled: ($, { outcome }) => {
      if (!Phase.is("Pending")($.model.phase)) {
        return $.model
      }

      return Match.value(outcome).pipe(
        Match.when("invalid", () =>
          $.evolve({ phase: Phase.Editing({ visible: false, invalid: true }) })
        ),

        Match.when("unconfirmed", () =>
          $.evolve({ phase: Phase.Unconfirmed() })
        ),

        Match.when("reset", () =>
          $.evolve({ phase: Phase.Reset() }).emit(
            ResetPasswordEvent.PasswordReset()
          )
        ),

        Match.exhaustive
      )
    }
  },
  view: (h, { phase }) =>
    card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h).children(cardTitle(h).children("Reset Password")),
      cardContent(h).children(resetBody(h, phase))
    )
})
