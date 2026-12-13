import type { Html } from "effect/ui/html"
import { organizationLogoImage } from "./logo-image"

export const createLabel = "Create organization"
export const organizationsLabel = "Organizations"
export const description =
  "Create an organization to collaborate with others and manage shared access."

const paths = {
  briefcase: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",
  chevrons: "m7 10 5-5 5 5m-10 4 5 5 5-5",
  chevronsUpDown: "m7 15 5 5 5-5",
  plus: "M12 8v8m-4-4h8M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0Z",
  settings:
    "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  check: "m5 12 4 4L19 6"
} as const

export const organizationIcon = <Msg>(
  h: Html.H<Msg>,
  name: keyof typeof paths
) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .class("size-4 shrink-0")
    .children(
      h.path.attr("d", paths[name]),
      name === "chevronsUpDown" && h.path.attr("d", "m7 9 5-5 5 5"),
      name === "briefcase" &&
        h.rect.attrs({ width: "20", height: "14", x: "2", y: "6", rx: "2" })
    )

export const organizationMark = <Msg>(
  h: Html.H<Msg>,
  compact = false,
  organization?: { readonly name: string; readonly logo?: string | null }
) =>
  h.span
    .class(
      "grid shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted/60 text-muted-foreground",
      compact ? "size-8" : "size-9"
    )
    .children(
      (organization &&
        organizationLogoImage(h, organization, "size-full", true)) ||
        organizationIcon(h, "briefcase")
    )

export const membershipSkeleton = <Msg>(h: Html.H<Msg>) =>
  h.span
    .attr("aria-hidden", "true")
    .class("flex animate-pulse items-center gap-3")
    .children(
      h.span.class("size-9 rounded-lg bg-muted"),
      h.span
        .class("flex flex-col gap-2")
        .children(
          h.span.class("h-3 w-24 rounded-sm bg-muted"),
          h.span.class("h-2.5 w-16 rounded-sm bg-muted")
        )
    )
