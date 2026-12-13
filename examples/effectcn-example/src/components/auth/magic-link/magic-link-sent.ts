import {
  createQrCodeSvgData,
  getEmailProviderLink,
  type EmailProviderLink
} from "@better-auth-ui/core"
import {
  AuthSettings,
  readMagicLinkOptions,
  type MagicLinkOptions
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Tooltip } from "effect/ui/kit"
import { cn } from "#lib/cn"
import { buttonVariants } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import { signUpLink } from "./magic-link-button"

export const MAGIC_LINK_SENT_STORAGE_KEY = "better-auth-ui.magic-link-sent"
const Message = UiSchema.TaggedEnum({
  ChangedInboxTip: { open: Schema.Boolean }
})
const Def = Html.component({
  name: "MagicLinkSent",
  props: Schema.Struct({
    className: Schema.optional(Schema.String),
    email: Schema.optional(Schema.Redacted(Schema.String)),
    signUpHref: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  restore: false
})

export function makeMagicLinkSent(
  options: MagicLinkOptions,
  settings: Pick<AuthSettings["Service"], "localization" | "emailAndPassword">
) {
  const copy = settings.localization.auth,
    labels = options.localization
  const inbox = Def.fragment(
    (h, provider: EmailProviderLink, open: boolean) => {
      const qr = open
        ? Option.some(createQrCodeSvgData(provider.loginUrl))
        : Option.none()
      return Tooltip(h, {
        props: { open, sideOffset: 8, describesTrigger: true },
        onEmit: {
          RequestedOpen: () => Message.ChangedInboxTip({ open: true }),
          RequestedClose: () => Message.ChangedInboxTip({ open: false })
        },
        view: (tip) =>
          h.div.class("grid").children(
            tip
              .trigger(h.a)
              .attrs({
                href: provider.loginUrl,
                target: "_blank",
                rel: "noopener noreferrer"
              })
              .class(buttonVariants())
              .children(
                copy.openEmailProvider.replace(
                  "{{provider}}",
                  () => provider.companyProvider
                ),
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
                      "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v6h-6"
                    )
                  )
              ),
            tip
              .positioner(h.div.class("z-50 border-0 bg-transparent"))
              .children(
                tip
                  .popup(
                    h.div.class(
                      "grid justify-items-center gap-2 rounded-md bg-foreground p-3 text-xs text-background"
                    )
                  )
                  .children(
                    Option.isSome(qr) &&
                      h.svg
                        .attrs({
                          viewBox: `0 0 ${qr.value.size} ${qr.value.size}`,
                          "aria-hidden": "true"
                        })
                        .class("size-40")
                        .children(
                          h.path.attrs({
                            fill: "white",
                            d: `M0 0h${qr.value.size}v${qr.value.size}H0z`
                          }),
                          h.path.attrs({
                            fill: "black",
                            d: qr.value.path,
                            "shape-rendering": "crispEdges"
                          })
                        ),
                    h.p
                      .class("max-w-40 text-center")
                      .children(
                        copy.scanToOpenEmailProvider.replace(
                          "{{provider}}",
                          () => provider.companyProvider
                        )
                      )
                  )
              )
          )
      })
    }
  )
  return Def.make({
    init: () => ({ open: false }),
    update: { ChangedInboxTip: ($, { open }) => $.evolve({ open }) },
    view: (h, model) => {
      const email = h.props.email && Redacted.value(h.props.email)
      const provider = email && getEmailProviderLink(email)
      return card(h, {
        className: cn("w-full max-w-sm", h.props.className)
      }).children(
        cardHeader(h).children(cardTitle(h).children(copy.checkYourEmailTitle)),
        cardContent(h).children(
          h.div.class("grid gap-4").children(
            h.p
              .attr("role", "status")
              .class("text-sm text-muted-foreground")
              .children(
                email
                  ? labels.magicLinkSentTo.replace("{{email}}", () => email)
                  : labels.magicLinkSent
              ),
            !!provider && inbox(h, provider, model.open)
          ),
          settings.emailAndPassword?.enabled !== false &&
            signUpLink(h, copy, h.props.signUpHref ?? "/auth/sign-up")
        )
      )
    }
  })
}

export const magicLinkSentFromSettings = Effect.map(AuthSettings, (settings) =>
  readMagicLinkOptions(settings).pipe(
    Option.map((options) => makeMagicLinkSent(options, settings))
  )
)
