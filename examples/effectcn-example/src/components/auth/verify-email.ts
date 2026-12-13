import {
  createQrCodeSvgData,
  type EmailProviderLink,
  type QrCodeSvgData,
  getEmailProviderLink,
  localization
} from "@better-auth-ui/core"
import {
  SendVerificationEmail,
  SendVerificationEmailOutcome
} from "@better-auth-ui/effect-ui"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Tooltip } from "effect/ui/kit"
import { Match, Option, Schema, Stream } from "effect"
import { cn } from "#lib/cn"
import { Button, buttonVariants } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"

const legacy = {
  CooldownTicked: {},
  ResendRequested: {},
  ResendSettled: { outcome: SendVerificationEmailOutcome },
  InboxTipChanged: { open: Schema.Boolean }
}
export const VerifyEmailMessage = UiSchema.TaggedEnum(legacy)

const message = UiSchema.TaggedEnum({
  ...legacy,
  TickedCooldown: {},
  RequestedResend: {},
  SettledResend: legacy.ResendSettled,
  ChangedInboxTip: legacy.InboxTipChanged
})

const copy = localization.auth
const cooldownSeconds = 60
const description = "text-sm leading-normal font-normal text-muted-foreground"

function inboxProvider(hint: string | undefined) {
  const domain = hint?.trim().toLowerCase()
  if (!domain || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(domain)) {
    return Option.none()
  }

  // The lookup expects an email-shaped value; give it only the domain.
  const provider = getEmailProviderLink(`@${domain}`)
  if (!provider || !URL.canParse(provider.loginUrl)) {
    return Option.none()
  }

  const { protocol, username, password } = new URL(provider.loginUrl)
  return protocol === "https:" && !username && !password
    ? Option.some(provider)
    : Option.none()
}

const verifyEmailProps = Schema.Struct({
  className: Schema.optional(Schema.String),
  pending: Schema.optional(Schema.Boolean),
  inboxDomain: Schema.optional(Schema.String)
})

export type VerifyEmailProps = typeof verifyEmailProps.Type

const ResendPhase = UiSchema.TaggedEnum({
  Ready: {},
  Sending: {},
  Unconfirmed: {}
})

const Def = Html.component({
  name: "VerifyEmail",
  props: verifyEmailProps,
  model: Schema.Struct({
    cooldown: Schema.Number,
    resendPhase: ResendPhase,
    inboxTipOpen: Schema.Boolean
  }),
  message,
  restore: false
})

const providerQr = Def.fragment((h, { size, path }: QrCodeSvgData) =>
  h.svg
    .attrs({ viewBox: `0 0 ${size} ${size}`, "aria-hidden": "true" })
    .class("size-40")
    .children(
      h.path.attrs({ fill: "white", d: `M0 0h${size}v${size}H0z` }),
      h.path.attrs({ fill: "black", d: path, "shape-rendering": "crispEdges" })
    )
)

const providerLink = Def.fragment(
  (h, provider: EmailProviderLink, inboxTipOpen: boolean) => {
    const maybeQr = inboxTipOpen
      ? Option.some(createQrCodeSvgData(provider.loginUrl))
      : Option.none()

    return Tooltip(h, {
      props: {
        open: inboxTipOpen,
        sideOffset: 8,
        describesTrigger: true
      },
      onEmit: {
        RequestedOpen: () => message.ChangedInboxTip({ open: true }),
        RequestedClose: () => message.ChangedInboxTip({ open: false })
      },
      view: (tip) =>
        h.div.class("grid").children(
          tip
            .trigger(h.a)
            .class(buttonVariants())
            .attrs({
              href: provider.loginUrl,
              target: "_blank",
              rel: "noopener noreferrer"
            })
            .children(
              copy.openEmailProvider.replace(
                "{{provider}}",
                provider.companyProvider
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
            .positioner(
              h.div.class("z-50 overflow-visible border-0 bg-transparent")
            )
            .children(
              tip
                .popup(
                  h.div.class(
                    "flex flex-col items-center gap-2 rounded-md bg-foreground p-3 text-xs text-background"
                  )
                )
                .children(
                  Option.isSome(maybeQr) && providerQr(h, maybeQr.value),
                  h.p
                    .class("max-w-40 text-center leading-snug")
                    .children(
                      copy.scanToOpenEmailProvider.replace(
                        "{{provider}}",
                        provider.companyProvider
                      )
                    )
                )
            )
        )
    })
  }
)

const resendControls = Def.fragment(
  (h, { cooldown, resendPhase }: typeof Def.model.Type) => {
    const sending = ResendPhase.is("Sending")(resendPhase)

    return [
      Button(h, {
        variant: "outline",
        loading: sending,
        props: { type: "button", disabled: cooldown > 0 || sending },
        onPress: message.RequestedResend()
      }).children(
        cooldown > 0
          ? copy.resendIn.replace("{{seconds}}", globalThis.String(cooldown))
          : copy.resend
      ),
      ResendPhase.is("Unconfirmed")(resendPhase) &&
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive")
          .children("Could not confirm the link request.")
    ]
  }
)

const signInLink = Def.fragment((h) =>
  h.p
    .class(description, "mt-4 text-center")
    .children(
      copy.alreadyVerifiedYourEmail,
      " ",
      h.a
        .attr("href", "/auth/sign-in")
        .class("underline underline-offset-4 hover:text-primary")
        .children(copy.signIn)
    )
)

const tick = Def.update("TickedCooldown", ($) =>
  $.props.pending === true && $.model.cooldown > 0
    ? $.evolve({ cooldown: $.model.cooldown - 1 })
    : $.model
)

const resend = Def.update("RequestedResend", ($) =>
  $.props.pending !== true ||
  $.model.cooldown > 0 ||
  ResendPhase.is("Sending")($.model.resendPhase)
    ? $.model
    : $.evolve({ resendPhase: ResendPhase.Sending() }).run(
        SendVerificationEmail.make().pipe(
          Command.map((outcome) => message.SettledResend({ outcome }))
        )
      )
)

const settled = Def.update("SettledResend", ($, { outcome }) =>
  !ResendPhase.is("Sending")($.model.resendPhase)
    ? $.model
    : Match.value(outcome).pipe(
        Match.when("acknowledged", () =>
          $.evolve({
            resendPhase: ResendPhase.Ready(),
            cooldown: cooldownSeconds
          })
        ),
        Match.when("unconfirmed", () =>
          $.evolve({ resendPhase: ResendPhase.Unconfirmed(), cooldown: 0 })
        ),
        Match.exhaustive
      )
)

const changedTip = Def.update("ChangedInboxTip", ($, { open }) =>
  $.evolve({ inboxTipOpen: open })
)

export const VerifyEmail = Def.make({
  init: () => ({
    cooldown: cooldownSeconds,
    resendPhase: ResendPhase.Ready(),
    inboxTipOpen: false
  }),
  subscriptions: ({ model, props }) => [
    props.pending === true &&
      model.cooldown > 0 &&
      Subscription.make(
        "cooldown",
        Stream.tick("1 second").pipe(
          Stream.drop(1),
          Stream.as(message.TickedCooldown())
        )
      )
  ],
  update: {
    TickedCooldown: tick,

    RequestedResend: resend,

    SettledResend: settled,

    ChangedInboxTip: changedTip,

    CooldownTicked: ($) => tick($, message.TickedCooldown()),

    ResendRequested: ($) => resend($, message.RequestedResend()),

    ResendSettled: ($, { outcome }) =>
      settled($, message.SettledResend({ outcome })),

    InboxTipChanged: ($, { open }) =>
      changedTip($, message.ChangedInboxTip({ open }))
  },
  view: (h, model) => {
    const pending = h.props.pending === true
    const maybeProvider = pending
      ? inboxProvider(h.props.inboxDomain)
      : Option.none()

    return card(h, {
      className: cn("w-full max-w-sm", h.props.className)
    }).children(
      cardHeader(h).children(cardTitle(h).children(copy.verifyEmail)),
      cardContent(h).children(
        h.div
          .class("flex flex-col gap-4")
          .children(
            h.p.class(description).children(copy.checkYourEmail),
            pending &&
              h.div
                .class("flex flex-col gap-3")
                .children(
                  Option.isSome(maybeProvider) &&
                    providerLink(h, maybeProvider.value, model.inboxTipOpen),
                  ...resendControls(h, model)
                )
          ),
        signInLink(h)
      )
    )
  }
})
