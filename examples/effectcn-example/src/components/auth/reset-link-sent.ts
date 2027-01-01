import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"

export const ResetLinkSentEvent = UiSchema.TaggedEnum({
  ReturnRequested: {},
  SignInRequested: {}
})

/** A neutral request receipt, not confirmation of delivery or reset access. */
const Message = UiSchema.TaggedEnum({
  RequestedReturn: {},
  RequestedSignIn: {},
  ReturnRequested: {},
  SignInRequested: {}
})

export const ResetLinkSent = Html.component({
  name: "ResetLinkSent",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Message,
  events: ResetLinkSentEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    RequestedReturn: ($) => $.emit(ResetLinkSentEvent.ReturnRequested()),

    RequestedSignIn: ($) => $.emit(ResetLinkSentEvent.SignInRequested()),

    ReturnRequested: ($) => $.emit(ResetLinkSentEvent.ReturnRequested()),

    SignInRequested: ($) => $.emit(ResetLinkSentEvent.SignInRequested())
  },
  view: (h) =>
    renderResetLinkSentCard(h, {
      returnRequested: Message.RequestedReturn(),
      signInRequested: Message.RequestedSignIn()
    })
})

type ReceiptTags<Msg> = Pick<
  Html.Tags<Msg>,
  "section" | "div" | "h1" | "p" | "button"
>

export function resetLinkSentCard<Msg>(
  h: ReceiptTags<Msg>,
  returnRequested: NoInfer<Msg>,
  signInRequested: NoInfer<Msg>
) {
  return renderResetLinkSentCard(h, { returnRequested, signInRequested })
}

export function renderResetLinkSentCard<Msg>(
  h: ReceiptTags<Msg>,
  {
    returnRequested,
    signInRequested
  }: {
    readonly returnRequested: NoInfer<Msg>
    readonly signInRequested: NoInfer<Msg>
  }
) {
  return card(h, { className: "w-full max-w-sm" }).children(
    cardHeader(h).children(cardTitle(h).children("Check your email")),
    cardContent(h)
      .class("grid gap-4")
      .children(
        h.p
          .attr("role", "status")
          .class("text-sm text-muted-foreground")
          .children(
            "If the address is eligible, check your email for a reset link."
          ),
        Button(h, { variant: "outline", props: { type: "button" } })
          .on("click", returnRequested, { preventDefault: "always" })
          .children("Use a different email"),
        Button(h, { variant: "link", props: { type: "button" } })
          .on("click", signInRequested, { preventDefault: "always" })
          .children("Sign In")
      )
  )
}
