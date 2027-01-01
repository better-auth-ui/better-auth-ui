import { SessionState, SessionStatus } from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Match, Schema } from "effect"

export const AuthRedirectMessage = UiSchema.TaggedEnum({
  Settled: { status: SessionState }
})

export const AuthRedirectEvent = UiSchema.TaggedEnum({
  Continue: {},
  SignIn: {}
})

export const AuthRedirect = Html.component({
  name: "AuthRedirect",
  props: Schema.Struct({ className: Schema.optional(Schema.String) }),
  model: Schema.Struct({
    status: Schema.Literals(["pending", "signedIn", "anonymous", "unavailable"])
  }),
  message: AuthRedirectMessage,
  events: AuthRedirectEvent,
  restore: false
}).make({
  init: ($) =>
    $.set({ status: "pending" }).run(
      SessionStatus.make().pipe(
        Command.map((status) => AuthRedirectMessage.Settled({ status }))
      )
    ),
  update: {
    Settled: ($, { status }) => {
      if ($.model.status !== "pending") {
        return $.model
      }

      const settled = $.evolve({ status })
      return Match.value(status).pipe(
        Match.when("signedIn", () =>
          settled.emit(AuthRedirectEvent.Continue())
        ),
        Match.when("anonymous", () => settled.emit(AuthRedirectEvent.SignIn())),
        Match.when("unavailable", () => settled),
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
      Match.when("unavailable", () =>
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive", h.props.className)
          .children("Could not check your session.")
      ),
      Match.when("signedIn", () => h.div.attr("hidden", "")),
      Match.when("anonymous", () => h.div.attr("hidden", "")),
      Match.exhaustive
    )
})
