import type { Html } from "effect/ui/html"
import { Schema } from "effect"

export const props = Schema.Struct({
  className: Schema.optionalKey(Schema.String)
})
export const paths = {
  shieldOff: "m2 2 20 20M4 5v7c0 7 8 10 8 10s3-1 5-4m3-4V5l-8-3-4 2",
  shield: "M12 22s8-3 8-10V5l-8-3-8 3v7c0 7 8 10 8 10Zm-3-10 2 2 4-4",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5",
  plus: "M12 5v14M5 12h14",
  edit: "m14 5 5 5M3 21l5-1L21 7l-5-5L3 15v6Z",
  rotate: "M3 10a9 9 0 1 1 2 8M3 4v6h6",
  trash: "M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7",
  check: "m5 12 4 4 10-10",
  chevron: "m9 18 6-6-6-6"
} as const
export function icon<M>(
  h: Pick<Html.Tags<M>, "svg" | "path">,
  name: keyof typeof paths,
  classes = "size-4 shrink-0"
) {
  return h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .class(classes)
    .children(h.path.attr("d", paths[name]))
}
export const muted = "text-sm text-muted-foreground"
export const skeleton = "animate-pulse rounded-md bg-muted"
export function emptyState<M>(
  h: Pick<Html.Tags<M>, "div" | "p" | "svg" | "path">,
  type: "shield" | "code",
  title: string,
  description: string
) {
  return h.div
    .class("flex flex-col items-center gap-3 text-center")
    .children(
      h.div
        .class("grid size-10 place-items-center rounded-xl bg-muted")
        .children(icon(h, type, "size-5")),
      h.div
        .class("grid max-w-sm gap-1")
        .children(
          h.p.class("text-sm font-medium").children(title),
          h.p.class(muted).children(description)
        )
    )
}
