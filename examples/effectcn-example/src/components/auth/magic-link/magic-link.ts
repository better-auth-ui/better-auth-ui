import { LastUsedBadge } from "../last-used-badge"
import { getSafeRedirectTo, validateEmailAddress } from "@better-auth-ui/core"
import { getSsoFallbackEmail } from "@better-auth-ui/core/plugins/sso"
import {
  AuthSettings,
  type CaptchaBinding,
  type CaptchaTake,
  withCaptcha,
  readEmailOtpOptions,
  readMagicLinkOptions,
  RequestMagicLink,
  RequestMagicLinkOutcome,
  type MagicLinkOptions
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Redacted, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { cn } from "#lib/cn"
import { button, buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardHeader, cardTitle, cardContent } from "../../ui/card"
import { ethereumFromSettings, type EthereumAction } from "../sign-in-ethereum"
import { passkeyAction, type PasskeyAction } from "../passkey-plugin"
import { signUpLink } from "./magic-link-button"

const actionStyle =
  "h-8 rounded-lg bg-clip-padding px-2.5 text-sm leading-5 [&_svg]:size-4"
const outlineStyle = cn(
  actionStyle,
  "border-border shadow-none hover:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
)

const Secret = Schema.Redacted(Schema.String)
export class StartSocialSignIn extends Command.Service<StartSocialSignIn>()(
  "auth/MagicLinkSocialSignIn",
  {
    args: { provider: Schema.String, callbackURL: Schema.optionalKey(Secret) },
    success: Schema.Boolean
  }
) {}

const Phase = UiSchema.TaggedEnum({
  Editing: { error: Schema.Option(Schema.String) },
  Sending: {},
  StartingSocial: {},
  Acknowledged: {}
})
const Message = UiSchema.TaggedEnum({
  ConfirmedAlternative: {},
  EditedEmail: { email: Secret },
  SubmittedRequest: {},
  SelectedProvider: { provider: Schema.String },
  SettledSocial: { redirecting: Schema.Boolean },
  SettledRequest: { outcome: RequestMagicLinkOutcome }
})
export const MagicLinkEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  RequestAcknowledged: { email: Secret }
})
const EmailCodeEntry = Schema.Struct({
  href: Schema.String,
  label: Schema.String
})

const Def = Html.component({
  name: "MagicLink",
  props: Schema.Struct({
    emailCodeEntry: Schema.optional(EmailCodeEntry),
    initialEmail: Schema.optional(Secret),
    className: Schema.optional(Schema.String),
    socialPosition: Schema.optional(Schema.Literals(["top", "bottom"])),
    socialLayout: Schema.optional(
      Schema.Literals(["auto", "vertical", "horizontal", "grid"])
    ),
    socialProviders: Schema.optional(
      Schema.Array(
        Schema.Union([
          Schema.Struct({ name: Schema.String, id: Schema.String }),
          Schema.Struct({ name: Schema.String, href: Schema.String })
        ])
      )
    ),
    callbackURL: Schema.optional(Secret),
    newUserCallbackURL: Schema.optional(Secret),
    errorCallbackURL: Schema.optional(Secret),
    signInHref: Schema.optional(Schema.String),
    signUpHref: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({ email: Secret, phase: Phase }),
  message: Message,
  events: MagicLinkEvent,
  restore: false
})

export function makeMagicLink(
  options: MagicLinkOptions,
  settings: Pick<AuthSettings["Service"], "localization" | "emailAndPassword">,
  passkey?: PasskeyAction,
  ethereum?: EthereumAction,
  captcha?: CaptchaBinding,
  emailCodeEntry?: typeof EmailCodeEntry.Type
) {
  const copy = settings.localization.auth,
    labels = options.localization
  const passwordEnabled = settings.emailAndPassword?.enabled !== false
  const providerMark = Def.fragment((h, id: string, name: string) => {
    if (id === "google") {
      return h.svg
        .attrs({ viewBox: "0 0 16 16", "aria-hidden": "true" })
        .children(
          h.g
            .attrs({
              fill: "none",
              "fill-rule": "evenodd",
              "clip-rule": "evenodd"
            })
            .children(
              h.path.attrs({
                fill: "#f44336",
                d: "M7.209 1.061c.725-.081 1.154-.081 1.933 0a6.57 6.57 0 0 1 3.65 1.82a100 100 0 0 0-1.986 1.93q-1.876-1.59-4.188-.734q-1.696.78-2.362 2.528a78 78 0 0 1-2.148-1.658a.26.26 0 0 0-.16-.027q1.683-3.245 5.26-3.86",
                opacity: "0.987"
              }),
              h.path.attrs({
                fill: "#ffc107",
                d: "M1.946 4.92q.085-.013.161.027a78 78 0 0 0 2.148 1.658A7.6 7.6 0 0 0 4.04 7.99q.037.678.215 1.331L2 11.116Q.527 8.038 1.946 4.92",
                opacity: "0.997"
              }),
              h.path.attrs({
                fill: "#448aff",
                d: "M12.685 13.29a26 26 0 0 0-2.202-1.74q1.15-.812 1.396-2.228H8.122V6.713q3.25-.027 6.497.055q.616 3.345-1.423 6.032a7 7 0 0 1-.51.49",
                opacity: "0.999"
              }),
              h.path.attrs({
                fill: "#43a047",
                d: "M4.255 9.322q1.23 3.057 4.51 2.854a3.94 3.94 0 0 0 1.718-.626q1.148.812 2.202 1.74a6.62 6.62 0 0 1-4.027 1.684a6.4 6.4 0 0 1-1.02 0Q3.82 14.524 2 11.116z",
                opacity: "0.993"
              })
            )
        )
    }
    if (id === "github") {
      return h.svg
        .attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
        .children(
          h.path.attrs({
            fill: "currentColor",
            d: "M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
          })
        )
    }
    return h.span.attr("aria-hidden", "true").children(name.slice(0, 1))
  })
  const providers = Def.fragment((h, busy: boolean) => {
    const items = h.props.socialProviders ?? []
    if (Array.isReadonlyArrayEmpty(items)) {
      return false
    }
    const preferred = h.props.socialLayout ?? "auto"
    const auto = items.length >= 4 ? "horizontal" : "vertical"
    const layout = preferred === "auto" ? auto : preferred
    const classes = {
      vertical: "flex flex-col",
      horizontal: "flex flex-row flex-wrap",
      grid: "grid grid-cols-2"
    }
    const links = h.div.class("gap-3", classes[layout]).children(
      ...Array.map(items, (item) => {
        const label = copy.continueWith.replace("{{provider}}", () => item.name)
        if ("id" in item)
          return h.button
            .attrs({
              type: "button",
              "aria-label": layout === "vertical" ? label : item.name
            })
            .disabled(busy)
            .class(
              buttonVariants({ variant: "outline", class: outlineStyle }),
              "relative overflow-visible",
              layout === "horizontal" && "flex-1"
            )
            .on("click", () => Message.SelectedProvider({ provider: item.id }))
            .children(
              providerMark(h, item.id, item.name),
              layout !== "horizontal" &&
                (layout === "vertical" ? label : item.name),
              LastUsedBadge(h, {
                key: item.id,
                props: { method: item.id, floating: true }
              })
            )
        return h.a
          .attrs({
            href: busy ? undefined : item.href,
            "aria-disabled": busy ? "true" : undefined
          })
          .class(buttonVariants({ variant: "outline", class: outlineStyle }))
          .children(label)
      })
    )
    const separator = h.div
      .class("relative flex h-5 items-center text-xs")
      .children(
        h.div
          .attr("aria-hidden", "true")
          .class("absolute inset-x-0 top-1/2 h-px bg-border"),
        h.span
          .class("relative mx-auto bg-card px-2 text-muted-foreground")
          .children(copy.or)
      )
    return h.props.socialPosition === "top"
      ? h.div.class("grid gap-6").children(links, separator)
      : h.div.class("-mt-2 grid gap-4").children(separator, links)
  })
  const methodLink = Def.fragment(
    (
      h,
      {
        href,
        label,
        busy,
        method
      }: typeof EmailCodeEntry.Type & {
        readonly busy: boolean
        readonly method: "password" | "code"
      }
    ) =>
      h.a
        .attrs({
          href: busy ? undefined : href,
          "aria-disabled": busy ? "true" : undefined
        })
        .class(buttonVariants({ variant: "outline", class: outlineStyle }))
        .children(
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
            .children(
              ...(method === "password"
                ? [
                    h.rect.attrs({
                      width: "18",
                      height: "11",
                      x: "3",
                      y: "11",
                      rx: "2",
                      ry: "2"
                    }),
                    h.path.attr("d", "M7 11V7a5 5 0 0 1 10 0v4")
                  ]
                : [
                    h.path.attr(
                      "d",
                      "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"
                    ),
                    h.circle.attrs({
                      cx: "16.5",
                      cy: "7.5",
                      r: ".5",
                      fill: "currentColor"
                    })
                  ])
            ),
          label
        )
  )
  const form = Def.fragment((h, model: typeof Def.model.Type) => {
    const busy = !Phase.is("Editing")(model.phase)
    const maybeError = Phase.is("Editing")(model.phase)
      ? model.phase.error
      : Option.none()
    const errorId = h.id("email-error")
    const code = h.props.emailCodeEntry ?? emailCodeEntry
    return h.form
      .attrs({
        method: "post",
        novalidate: "",
        "aria-label": copy.signIn,
        "aria-busy": busy ? "true" : "false"
      })
      .class("grid gap-5")
      .on("submit", () => Message.SubmittedRequest(), {
        preventDefault: "always"
      })
      .children(
        h.div.class("grid gap-2").children(
          h.label
            .attr("for", h.id("email"))
            .class("text-sm leading-snug font-medium")
            .children(copy.email),
          h.input
            .id(h.id("email"))
            .attrs({
              type: "email",
              autocomplete: "email",
              required: "",
              name: "email",
              placeholder: copy.emailPlaceholder,
              value: Redacted.value(model.email),
              "aria-invalid": Option.isSome(maybeError) ? "true" : undefined,
              "aria-describedby": Option.isSome(maybeError)
                ? errorId
                : undefined
            })
            .disabled(busy)
            .class(
              inputVariants({
                class:
                  "h-8 rounded-lg bg-transparent px-2.5 py-1 text-base shadow-none md:text-sm dark:bg-input/30"
              })
            )
            .on("input", ({ value }) =>
              Message.EditedEmail({ email: Redacted.make(value) })
            )
        ),
        h.div
          .class(
            "grid gap-3 **:data-[slot=passkey-button]:bg-clip-padding **:data-[slot=passkey-button]:text-sm **:data-[slot=passkey-button]:leading-5 **:data-[slot=passkey-button]:shadow-none"
          )
          .children(
            button(h, {
              class: actionStyle,
              loading: Phase.is("Sending")(model.phase),
              props: { type: "submit", disabled: busy }
            }).children(labels.sendMagicLink),
            ethereum?.Button(h, {
              props: { disabled: busy },
              onEmit: { SignedIn: () => Message.ConfirmedAlternative() }
            }),
            passwordEnabled &&
              methodLink(h, {
                href: h.props.signInHref ?? "/auth/sign-in",
                label: copy.continueWith.replace(
                  "{{provider}}",
                  () => copy.password
                ),
                busy,
                method: "password"
              }),
            code && methodLink(h, { ...code, busy, method: "code" }),
            passkey?.Button(h, {
              props: {
                autoFill: passkey.autoFill,
                label: passkey.label,
                error: passkey.error,
                disabled: busy
              },
              onEmit: { SignedIn: () => Message.ConfirmedAlternative() }
            })
          ),
        Option.isSome(maybeError) &&
          h.p
            .id(errorId)
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children(maybeError.value)
      )
  })
  return Def.make({
    init: ({ props }) => ({
      phase: Phase.Editing({ error: Option.none() }),
      email: props.initialEmail ?? Redacted.make(getSsoFallbackEmail())
    }),
    update: {
      ConfirmedAlternative: ($) =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({ phase: Phase.Acknowledged() }).emit(
              MagicLinkEvent.SignedIn()
            )
          : $,
      EditedEmail: ($, { email }) =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({ email, phase: Phase.Editing({ error: Option.none() }) })
          : $,

      SelectedProvider: ($, { provider }) => {
        if (!Phase.is("Editing")($.model.phase)) return $
        return $.evolve({ phase: Phase.StartingSocial() }).run(
          StartSocialSignIn.make({
            provider,
            ...($.props.callbackURL && { callbackURL: $.props.callbackURL })
          }).pipe(
            Command.map((redirecting) => Message.SettledSocial({ redirecting }))
          )
        )
      },

      SettledSocial: ($, { redirecting }) =>
        redirecting
          ? $
          : $.evolve({
              phase: Phase.Editing({
                error: Option.some(settings.localization.errors.generic)
              })
            }),

      SubmittedRequest: ($) => {
        if (!Phase.is("Editing")($.model.phase)) {
          return $
        }
        const email = Redacted.value($.model.email).trim()
        const invalid = validateEmailAddress(email, {
          invalidMessage: copy.invalidEmail,
          requiredMessage: copy.fieldRequired
        })
        if (invalid) {
          return $.evolve({
            phase: Phase.Editing({ error: Option.some(invalid.message) })
          })
        }
        const nextEmail = Redacted.make(email)
        return $.evolve({ phase: Phase.Sending(), email: nextEmail }).run(
          RequestMagicLink.make({
            email: nextEmail,
            ...($.props.callbackURL && { callbackURL: $.props.callbackURL }),
            ...($.props.newUserCallbackURL && {
              newUserCallbackURL: $.props.newUserCallbackURL
            }),
            ...($.props.errorCallbackURL && {
              errorCallbackURL: $.props.errorCallbackURL
            })
          }).pipe(Command.map((outcome) => Message.SettledRequest({ outcome })))
        )
      },

      SettledRequest: ($, { outcome }) => {
        if (!Phase.is("Sending")($.model.phase)) {
          return $
        }
        return outcome === "Acknowledged"
          ? $.evolve({
              phase: Phase.Acknowledged(),
              email: Redacted.make("")
            }).emit(
              MagicLinkEvent.RequestAcknowledged({ email: $.model.email })
            )
          : $.evolve({
              phase: Phase.Editing({
                error: Option.some(settings.localization.errors.generic)
              })
            })
      }
    },
    view: (h, model) => {
      const top = h.props.socialPosition === "top"
      const busy = !Phase.is("Editing")(model.phase)
      return card(h, {
        className: cn("w-full max-w-sm", h.props.className)
      }).children(
        cardHeader(h).children(
          cardTitle(h)
            .attr("class", "text-xl leading-7 font-medium")
            .children(copy.signIn)
        ),
        cardContent(h)
          .class("[&>p]:mx-auto [&>p]:w-fit [&>p]:leading-normal")
          .children(
            h.div
              .class("flex flex-col gap-6")
              .children(
                top && providers(h, busy),
                form(h, model),
                captcha &&
                  h.props.socialProviders?.some((item) => "id" in item) &&
                  h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
                !top && providers(h, busy)
              ),
            passwordEnabled &&
              signUpLink(h, copy, h.props.signUpHref ?? "/auth/sign-up")
          )
      )
    }
  })
}

function socialCallbackURL(callback: Redacted.Redacted, origin: string) {
  const path = getSafeRedirectTo(Redacted.value(callback), origin)
  // Never pass a path that becomes an external destination after decoding.
  return getSafeRedirectTo(decodeURIComponent(path), origin) === "/"
    ? "/"
    : path
}

export const readEmailCodeEntry = (settings: AuthSettings["Service"]) =>
  readEmailOtpOptions(settings).pipe(
    Option.filter((entry) => entry.signIn),
    Option.map((entry) => ({
      href: `/auth/${entry.viewPaths.auth.emailOtp}`,
      label: settings.localization.auth.continueWith.replace(
        "{{provider}}",
        () => entry.localization.emailOtp
      )
    })),
    Option.getOrUndefined
  )

export const magicLinkWithCaptcha = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) =>
    readMagicLinkOptions(settings).pipe(
      Option.map((options) =>
        Component.provide(
          makeMagicLink(
            options,
            settings,
            passkeyAction(settings),
            ethereumFromSettings(settings),
            captcha,
            readEmailCodeEntry(settings)
          ),
          socialSignInLayer(settings.authClient, captcha?.take)
        )
      )
    )
  )
export const magicLinkFromSettings = magicLinkWithCaptcha()
export const socialSignInLayer = (
  client: AuthSettings["Service"]["authClient"],
  take?: CaptchaTake
) =>
  StartSocialSignIn.toLayer(({ provider, callbackURL }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await withCaptcha(
          take,
          {
            provider,
            ...(callbackURL && {
              callbackURL: socialCallbackURL(
                callbackURL,
                window.location.origin
              )
            }),
            fetchOptions: {
              signal,
              retry: 0,
              mode: "same-origin" as const,
              redirect: "error" as const
            }
          },
          (input) => client.signIn.social(input)
        )
        return response.data?.redirect === true
      },
      catch: () => false
    }).pipe(Effect.orElseSucceed(() => false))
  )
