import { Effect, Layer, Schema } from "effect"
import { BrowserHost, Html } from "effect/ui/html"
import { card, cardContent, cardHeader, cardTitle } from "./components/ui/card"
import { launcherResult } from "./launcher-auth"

const AuthResult = Html.component({
  name: "AuthResult",
  props: Schema.Struct({
    title: Schema.String,
    description: Schema.String,
    intent: Schema.Literals(["danger", "warning", "success"]),
    href: Schema.String,
    label: Schema.String
  }),
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { title, description, intent, href, label } = h.props
    const icons = {
      success: { path: "M8 12l3 3 5-6", color: "text-primary" },
      warning: {
        path: "M12 8v5m0 3h.01",
        color: "text-amber-600 dark:text-amber-400"
      },
      danger: { path: "M9 9l6 6m-6 0 6-6", color: "text-destructive" }
    }
    const icon = icons[intent]

    return card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h)
        .class("justify-items-center text-center")
        .children(
          h.svg
            .attrs({
              "aria-hidden": "true",
              viewBox: "0 0 24 24",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round"
            })
            .class("mb-1 size-10", icon.color)
            .children(
              h.circle.attrs({ cx: "12", cy: "12", r: "10" }),
              h.path.attr("d", icon.path)
            ),
          cardTitle(h).children(title),
          h.p.class("text-muted-foreground").children(description)
        ),
      cardContent(h).children(
        h.a
          .attr("href", href)
          .class(
            "flex h-9 w-full items-center justify-center rounded-lg bg-primary font-medium text-primary-foreground"
          )
          .children(label)
      )
    )
  }
})

export function mountLauncherResult(root: HTMLElement, url: URL) {
  const result = launcherResult(url)
  document.title = `${result.title} · EffectCN Example`
  BrowserHost.mount(AuthResult, result, root, { head: false }).pipe(
    Layer.launch,
    Effect.runFork
  )
}
