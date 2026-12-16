import {
  SendVerificationEmail,
  SendVerificationEmailOutcome
} from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Match, Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"

const settledResult = { outcome: SendVerificationEmailOutcome }
export const VerifyEmailLinkMessage = UiSchema.TaggedEnum({
  RequestedLink: {},
  SendSettled: settledResult
})

const message = UiSchema.TaggedEnum({
  RequestedLink: {},
  SettledLinkRequest: settledResult,
  SendSettled: settledResult
})

const Def = Html.component({
  name: "VerifyEmailLink",
  props: Schema.Struct({
    status: Schema.Literals(["unverified", "verified", "unavailable"])
  }),
  model: Schema.Struct({
    acknowledged: Schema.Boolean,
    phase: Schema.Literals(["ready", "pending", "acknowledged", "unconfirmed"])
  }),
  message,
  restore: false
})

const settled = Def.update("SettledLinkRequest", ($, { outcome }) =>
  $.model.phase === "pending"
    ? $.evolve({
        phase: outcome,
        acknowledged: $.model.acknowledged || outcome === "acknowledged"
      })
    : $.model
)

const requestStatus = {
  ready: "Request a verification link for your account.",
  pending: "Requesting a link…",
  acknowledged:
    "Link request accepted. Delivery and verification are not confirmed.",
  unconfirmed: ""
} satisfies globalThis.Record<typeof Def.model.Type.phase, string>

export const VerifyEmailLink = Def.make({
  init: ($) => $.set({ acknowledged: false, phase: "ready" }),
  update: {
    RequestedLink: ($) => {
      if ($.props.status !== "unverified" || $.model.phase === "pending") {
        return $.model
      }

      return $.evolve({ phase: "pending" }).run(
        SendVerificationEmail.make().pipe(
          Command.map((outcome) => message.SettledLinkRequest({ outcome }))
        )
      )
    },

    SettledLinkRequest: settled,

    SendSettled: ($, { outcome }) =>
      settled($, message.SettledLinkRequest({ outcome }))
  },
  view: (h, { acknowledged, phase }) => {
    const { status } = h.props
    const pending = phase === "pending"
    const notice = Match.value(status).pipe(
      Match.when("verified", () => "Email verified."),
      Match.when("unavailable", () => ""),
      Match.when("unverified", () => requestStatus[phase]),
      Match.exhaustive
    )
    const alert = Match.value(status).pipe(
      Match.when(
        "unavailable",
        () => "Could not check your email verification status."
      ),
      Match.when("unverified", () =>
        phase === "unconfirmed" ? "Could not confirm the link request." : ""
      ),
      Match.when("verified", () => ""),
      Match.exhaustive
    )

    return card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h).children(cardTitle(h).children("Verify your email")),
      cardContent(h)
        .class("grid gap-4")
        .children(
          h.p
            .attr("role", "status")
            .class(notice ? "text-sm text-muted-foreground" : "sr-only")
            .children(notice),
          h.p
            .attr("role", "alert")
            .class(alert ? "text-sm text-destructive" : "sr-only")
            .children(alert),
          status === "unverified" &&
            Button(h, {
              loading: pending,
              props: { type: "button" },
              onPress: message.RequestedLink()
            }).children(acknowledged ? "Resend Link" : "Send Link")
        )
    )
  }
})
