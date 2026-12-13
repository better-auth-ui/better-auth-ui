import { buttonVariants } from "#ui/button"
import type { Html } from "effect/ui/html"
import { Def, type Message } from "./definition"

const paths = {
  users:
    "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M20 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8",
  add: "M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 8v6 M16 11h6",
  previous: "m15 18-6-6 6-6",
  next: "m9 18 6-6-6-6",
  check: "m4 12 5 5L20 6",
  close: "m6 6 12 12 M18 6 6 18",
  more: "M4 12h.01 M12 12h.01 M20 12h.01",
  overview: "M20 21v-2a7 7 0 0 0-14 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  sessions: "M3 4h18v13H3z M12 17v4 M8 21h8",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 m-2 5 6 6",
  copy: "M9 9h12v12H9z M15 6V3H3v12h3"
} as const
export function adminIcon<Msg>(h: Html.H<Msg>, name: keyof typeof paths) {
  return h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": name === "more" ? "4" : "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
    .class("size-4 shrink-0")
    .children(h.path.attr("d", paths[name]))
}
export const iconButton = Def.fragment(
  (
    h,
    label: string,
    name: keyof typeof paths,
    message: typeof Message.Type,
    disabled?: boolean
  ) =>
    h.button
      .attrs({ type: "button", "aria-label": label })
      .class(
        buttonVariants({ variant: "outline", size: "icon-sm" }),
        "disabled:opacity-50"
      )
      .disabled(!!disabled)
      .on("click", message)
      .children(adminIcon(h, name))
)
export const badge = Def.fragment(
  (h, label: string, kind: "role" | "active" | "banned") =>
    h.span
      .class(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        (
          {
            role: "border-border",
            active: "border-transparent bg-secondary text-secondary-foreground",
            banned: "border-transparent bg-destructive/10 text-destructive"
          } as const
        )[kind]
      )
      .children(label)
)
export const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm disabled:opacity-50"
