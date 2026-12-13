import type { AuthSettings, MagicLinkOptions } from "@better-auth-ui/effect-ui"
import type { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"

type AuthCopy = AuthSettings["Service"]["localization"]["auth"]

export function magicLinkButton<Msg>(
  h: Pick<Html.Tags<Msg>, "a" | "svg" | "path">,
  options: {
    readonly destination: "password" | "magicLink"
    readonly href: string
    readonly busy?: boolean
    readonly copy: AuthCopy
    readonly labels: MagicLinkOptions["localization"]
  }
) {
  const password = options.destination === "password"
  return h.a
    .attrs({
      href: options.busy ? undefined : options.href,
      "aria-disabled": options.busy ? "true" : undefined
    })
    .class(buttonVariants({ variant: "outline", class: "w-full" }))
    .children(
      h.svg
        .attrs({
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "2",
          "aria-hidden": "true"
        })
        .children(
          h.path.attr(
            "d",
            password
              ? "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3"
              : "M3 5h18v14H3z M3 6l9 7 9-7"
          )
        ),
      options.copy.continueWith.replace("{{provider}}", () =>
        password ? options.copy.password : options.labels.magicLink
      )
    )
}

export function signUpLink<Msg>(
  h: Pick<Html.Tags<Msg>, "a" | "p">,
  copy: AuthCopy,
  href: string
) {
  return h.p
    .class("mt-4 text-center text-sm text-muted-foreground")
    .children(
      copy.needToCreateAnAccount,
      " ",
      h.a
        .attr("href", href)
        .class("underline underline-offset-4")
        .children(copy.signUp)
    )
}
