import {
  SignOut as SignOutCommand,
  SignOutOutcome
} from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Match, Schema } from "effect"

export const signOutViewLayer = SignOutCommand.layer

export const SignOutMessage = UiSchema.TaggedEnum({
  Settled: { outcome: SignOutOutcome }
})

export const SignOutEvent = UiSchema.TaggedEnum({ SignedOut: {} })

export const SignOut = Html.component({
  name: "SignOut",
  props: Schema.Struct({ className: Schema.optional(Schema.String) }),
  model: Schema.Struct({
    status: Schema.Literals(["pending", "signedOut", "unconfirmed"])
  }),
  message: SignOutMessage,
  events: SignOutEvent,
  restore: false
}).make({
  init: ($) =>
    $.set({ status: "pending" }).run(
      SignOutCommand.make().pipe(
        Command.map((outcome) => SignOutMessage.Settled({ outcome }))
      )
    ),
  update: {
    Settled: ($, { outcome }) => {
      if ($.model.status !== "pending") {
        return $.model
      }

      const settled = $.evolve({ status: outcome })
      return Match.value(outcome).pipe(
        Match.when("signedOut", () => settled.emit(SignOutEvent.SignedOut())),
        Match.when("unconfirmed", () => settled),
        Match.exhaustive
      )
    }
  },
  view: (h, { status }) =>
    Match.value(status).pipe(
      Match.when("pending", () =>
        h.svg
          .attrs({
            role: "status",
            "aria-label": "Loading",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-linecap": "round",
            "stroke-linejoin": "round"
          })
          .class("m-auto size-4 animate-spin", h.props.className)
          .children(h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56"))
      ),
      Match.when("unconfirmed", () =>
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive", h.props.className)
          .children("Could not confirm sign-out.")
      ),
      Match.when("signedOut", () => h.div.attr("hidden", "")),
      Match.exhaustive
    )
})
