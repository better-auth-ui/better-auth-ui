import { Schema } from "effect"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"

const Props = Schema.Struct({
  title: Schema.String,
  description: Schema.String
})
export type ApiKeysEmptyProps = typeof Props.Type

/** Pass a button built by the owning card; this view never grants an action. */
export function apiKeysEmpty<Msg = never, R = never>({
  title,
  description,
  action
}: ApiKeysEmptyProps & { readonly action?: View.Children<Msg, R>[number] }) {
  return (h: Html.H<Msg>) =>
    h.div
      .class("flex flex-col items-center gap-4 p-6 text-center text-balance")
      .children(
        h.div.class("flex max-w-sm flex-col items-center gap-2").children(
          h.span
            .class(
              "mb-2 flex size-8 items-center justify-center rounded-lg bg-muted text-foreground"
            )
            .children(
              h.svg
                .class("size-4")
                .attrs({
                  viewBox: "0 0 24 24",
                  fill: "none",
                  stroke: "currentColor",
                  "stroke-width": "2",
                  "stroke-linecap": "round",
                  "stroke-linejoin": "round",
                  "aria-hidden": "true"
                })
                .children(
                  h.path.attr("d", "m2 21 9.6-9.6"),
                  h.path.attr(
                    "d",
                    "m7.5 15.5 2.3 2.3a1 1 0 0 1 0 1.4l-2.1 2.1a1 1 0 0 1-1.4 0L4 19"
                  ),
                  h.circle.attrs({ cx: "15.5", cy: "7.5", r: "5.5" })
                )
            ),
          h.h3
            .id(h.id("empty-title"))
            .class("font-heading text-sm font-medium tracking-tight")
            .children(title),
          h.p
            .class("text-sm/relaxed text-muted-foreground")
            .children(description)
        ),
        action
      )
}

export const ApiKeysEmpty = Html.component({
  name: "ApiKeysEmpty",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => apiKeysEmpty(h.props)(h)
})
