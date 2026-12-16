import { validateEmailAddress, type Localization } from "@better-auth-ui/core"
import type { siwePlugin } from "@better-auth-ui/core/plugins/siwe"
import { Effect, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"

const Outcome = Schema.Literals(["SignedIn", "Cancelled", "Unavailable"])
type Plugin = ReturnType<typeof siwePlugin>
export type SignWallet = (input: {
  options: Plugin
  email: string
  signal: AbortSignal
}) => Promise<typeof Outcome.Type>
const Email = Schema.Redacted(Schema.String)
const Phase = Schema.Literals([
  "idle",
  "collecting",
  "pending",
  "failed",
  "confirmed"
])
const Message = UiSchema.TaggedEnum({
  PressedEthereum: {},
  EditedEmail: { email: Email },
  CancelledEmail: {},
  SubmittedEmail: {},
  SettledSignature: { outcome: Outcome }
})
const Event = UiSchema.TaggedEnum({ SignedIn: {} })

export function makeEthereumButton(
  options: Plugin,
  locale: Localization,
  sign: SignWallet
) {
  const labels = options.localization
  const Request = Command.make(
    "SignInEthereum",
    { args: { email: Email } },
    ({ email }) =>
      Effect.tryPromise((signal) =>
        sign({ options, email: Redacted.value(email), signal })
      ).pipe(Effect.orElseSucceed(() => "Unavailable" as const))
  )
  const request = (email: Redacted.Redacted) =>
    Request.make({ email }).pipe(
      Command.map((outcome) => Message.SettledSignature({ outcome }))
    )
  const validate = (email: string) =>
    validateEmailAddress(email, {
      invalidMessage: locale.auth.invalidEmail,
      ...(options.email === "required" && {
        requiredMessage: locale.auth.fieldRequired
      })
    })
  const initial = {
    phase: "idle",
    email: Redacted.make(""),
    error: ""
  } as const
  return Html.component({
    name: "SignInEthereumButton",
    props: Schema.Struct({ disabled: Schema.Boolean }),
    model: Schema.Struct({ phase: Phase, email: Email, error: Schema.String }),
    message: Message,
    events: Event,
    restore: false
  }).make({
    init: () => initial,
    update: {
      PressedEthereum: ($) => {
        if (
          $.props.disabled ||
          ($.model.phase !== "idle" && $.model.phase !== "failed")
        )
          return $
        if (options.email === "none")
          return $.evolve({ phase: "pending", error: "" }).run(
            request(initial.email)
          )
        return $.evolve({ phase: "collecting", error: "" })
      },

      EditedEmail: ($, { email }) =>
        $.model.phase === "collecting" ? $.evolve({ email, error: "" }) : $,

      CancelledEmail: ($) => ($.model.phase === "collecting" ? initial : $),

      SubmittedEmail: ($) => {
        if ($.props.disabled || $.model.phase !== "collecting") return $
        const error = validate(Redacted.value($.model.email))
        if (error) return $.evolve({ error: error.message })
        return $.evolve({ phase: "pending", error: "" }).run(
          request($.model.email)
        )
      },

      SettledSignature: ($, { outcome }) => {
        if ($.model.phase !== "pending") return $
        if (outcome === "SignedIn")
          return $.evolve({ phase: "confirmed", email: initial.email }).emit(
            Event.SignedIn()
          )
        return outcome === "Cancelled"
          ? initial
          : $.evolve({ phase: "failed", error: locale.errors.generic })
      }
    },
    view: (h, model) =>
      h.div.class("grid gap-2").children(
        Button(h, {
          props: {
            type: "button",
            disabled:
              h.props.disabled || !["idle", "failed"].includes(model.phase)
          },
          variant: "outline",
          class: "w-full",
          onPress: Message.PressedEthereum()
        }).children(labels.continueWithEthereum),
        model.phase === "collecting" &&
          h.dialog
            .modal(true)
            .on("cancel", Message.CancelledEmail())
            .attr("aria-label", labels.continueWithEthereum)
            .class("grid gap-2")
            .children(
              h.label.children(
                options.email === "required"
                  ? labels.email
                  : labels.emailOptional,
                h.input
                  .attrs({
                    name: "siwe-email",
                    type: "email",
                    autocomplete: "email",
                    value: Redacted.value(model.email),
                    required: options.email === "required" ? "" : undefined
                  })
                  .on("input", ({ value }) =>
                    Message.EditedEmail({ email: Redacted.make(value) })
                  )
              ),
              h.p.children(labels.emailDescription),
              model.error !== "" &&
                h.p.attr("role", "alert").children(model.error),
              Button(h, {
                props: { type: "button" },
                variant: "outline",
                onPress: Message.CancelledEmail()
              }).children(locale.settings.cancel),
              Button(h, {
                props: { type: "button", disabled: h.props.disabled },
                onPress: Message.SubmittedEmail()
              }).children(labels.signMessage)
            ),
        model.phase === "failed" &&
          h.p.attr("role", "alert").children(model.error)
      )
  })
}
