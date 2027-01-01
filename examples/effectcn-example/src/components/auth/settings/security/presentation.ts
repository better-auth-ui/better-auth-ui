import { localization } from "@better-auth-ui/core"
import type { Html } from "effect/ui/html"
import { Button, buttonVariants } from "#ui/button"

export const settingsCopy = localization.settings
export const authCopy = localization.auth

export const heading = <Msg>(h: Html.H<Msg>, title: string) =>
  h.h2.class("mb-3 text-sm font-semibold").children(title)

export const feedback = <Msg>(
  h: Html.H<Msg>,
  role: "alert" | "status",
  text: string
) =>
  h.p
    .attr("role", role)
    .class("px-4 py-2 text-sm", role === "alert" && "text-destructive")
    .children(text)

export const retry = <Msg>(h: Html.H<Msg>, onPress: Msg) =>
  Button(h, {
    variant: "outline",
    size: "sm",
    props: { type: "button" },
    onPress
  }).children("Try again")

export const reauthenticate = <Msg>(
  h: Html.H<Msg>,
  href?: string,
  showTitle = true
) =>
  h.div.class("flex flex-col items-start gap-3").children(
    showTitle &&
      h.h3
        .class("text-sm font-medium")
        .children(settingsCopy.reauthenticationTitle),
    h.p
      .class("text-sm text-muted-foreground")
      .children(settingsCopy.reauthenticationDescription),
    href &&
      h.a
        .attr("href", href)
        .class(buttonVariants({ size: "sm" }))
        .children(settingsCopy.reauthenticationAction)
  )

export const navItemClass = (current: boolean) =>
  `inline-flex h-[calc(100%-1px)] shrink-0 items-center justify-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring ${current ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30" : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"}`

export const tabListClass =
  "flex h-8 w-max items-center rounded-lg bg-muted p-0.75"

export const navListClass = `${tabListClass} max-w-full overflow-x-auto [scrollbar-width:none] sm:overflow-visible`

const icons = {
  eye: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
  eyeOff:
    "m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A11 11 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-2.3 3M6.1 6.2C3.5 8.4 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4.1-.9",
  monitor: ["M8 21h8", "M12 17v4"],
  smartphone: "M7 2h10v20H7z M11 18h2",
  plug: "M12 22v-5m-5-5H5m14 0h-2M9 3v6m6-6v6m-8 0h10v4a5 5 0 0 1-10 0z",
  link: ["M9 17H7A5 5 0 0 1 7 7h2", "M15 7h2a5 5 0 1 1 0 10h-2", "M8 12h8"],
  unlink:
    "m3 3 18 18m-12-3-1 1a3.5 3.5 0 0 1-5-5l3-3m9-5 1-1a3.5 3.5 0 0 1 5 5l-3 3",
  signOut: [
    "m16 17 5-5-5-5",
    "M21 12H9",
    "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"
  ],
  close: "m6 6 12 12M18 6 6 18",
  shield:
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
  account: "M20 21a8 8 0 0 0-16 0",
  organization: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"
} as const

const iconPaths = (name: keyof typeof icons) => {
  const paths = icons[name]
  return typeof paths === "string" ? [paths] : paths
}

export const icon = <Msg>(h: Html.H<Msg>, name: keyof typeof icons) =>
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
    .class(
      "size-4",
      (name === "account" || name === "shield" || name === "organization") &&
        "shrink-0 text-muted-foreground",
      (name === "eye" || name === "eyeOff") && "min-h-4 min-w-4",
      (name === "link" ||
        name === "unlink" ||
        name === "signOut" ||
        name === "close") &&
        "max-h-3.5 max-w-3.5"
    )
    .children(
      name === "monitor" &&
        h.rect.attrs({ x: "2", y: "3", width: "20", height: "14", rx: "2" }),
      name === "account" && h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
      ...iconPaths(name).map((path) => h.path.attr("d", path)),
      name === "organization" &&
        h.rect.attrs({ x: "2", y: "6", width: "20", height: "14", rx: "2" }),
      name === "eye" && h.circle.attrs({ cx: "12", cy: "12", r: "3" })
    )

export const providerIcon = <Msg>(h: Html.H<Msg>, providerId: string) =>
  providerId === "github"
    ? h.svg
        .attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
        .class("size-4")
        .children(
          h.path.attrs({
            fill: "currentColor",
            d: "M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
          })
        )
    : icon(h, "plug")

export const rowClass =
  "flex w-full flex-wrap items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-sm"
export const rowMediaClass =
  "flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground"
export const itemMediaClass = "flex shrink-0 items-center justify-center"
export const rowTitleClass =
  "line-clamp-1 w-fit text-sm leading-snug font-medium"
export const rowDescriptionClass =
  "line-clamp-2 text-sm leading-normal text-muted-foreground"
export const smallAction =
  "gap-1 rounded-[min(var(--radius-md),12px)] bg-clip-padding text-[0.8rem] leading-[1.42857]"
export const outlineAction = `${smallAction} border-border shadow-none hover:bg-muted hover:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50`
export const rowSkeleton = <Msg>(h: Html.H<Msg>, key: string) =>
  h.div
    .key(key)
    .attr("aria-hidden", "true")
    .class(rowClass)
    .children(
      h.span.class("size-10 animate-pulse rounded-md bg-muted"),
      h.div
        .class("grid gap-2")
        .children(
          h.span.class("h-4 w-20 animate-pulse rounded-sm bg-muted"),
          h.span.class("h-3 w-32 animate-pulse rounded-sm bg-muted")
        )
    )

export const dialogClass =
  "relative grid w-[min(28rem,calc(100%-2rem))] gap-4 rounded-xl border bg-card p-5 text-card-foreground shadow-xl"
export const dialogBackdropClass = "fixed inset-0 bg-black/50"
export const dialogViewportClass = "fixed inset-0 grid place-items-center"
