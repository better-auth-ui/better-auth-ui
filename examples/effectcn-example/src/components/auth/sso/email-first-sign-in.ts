import { validateEmailAddress } from "@better-auth-ui/core"
import {
  getSsoFallbackEmail,
  type SsoAuthClient
} from "@better-auth-ui/core/plugins/sso"
import { AuthSettings, type CaptchaBinding } from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted, Schema } from "effect"
import { Command, Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import { SignInProps } from "../sign-in/definition"
import {
  ChallengeSignInEvent,
  configuredSignIn
} from "../sign-in-with-username"
import { readSsoOptions } from "../sso-plugin"
import { discoverSso, type SsoNavigation } from "./discovery"

const Email = Schema.Redacted(Schema.String)
const Phase = UiSchema.TaggedEnum({
  Entry: { error: Schema.Option(Schema.String) },
  Pending: { email: Email },
  Fallback: { email: Email },
  Redirecting: {}
})
const Outcome = Schema.Literals(["fallback", "failed", "redirected"])
export const SsoMessage = UiSchema.TaggedEnum({
  EditedEmail: {},
  SubmittedEmail: { email: Email },
  SettledDiscovery: { outcome: Outcome },
  ChangedEmail: {},
  Continued: { event: ChallengeSignInEvent }
})
const Def = Html.component({
  name: "EmailFirstSignIn",
  model: Phase,
  props: SignInProps,
  message: SsoMessage,
  events: ChallengeSignInEvent,
  restore: false
})

export function prefillSsoEmail(
  root: ParentNode,
  email = getSsoFallbackEmail()
) {
  const input = root.querySelector<HTMLInputElement>(
    'input[name="email"],input[name="identifier"]'
  )
  if (!email || !input || input.value) return
  input.value = email
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

const Prefill = Mount.make(
  "PrefillSsoEmail",
  { args: { email: Email } },
  (root: HTMLDivElement, { email }) =>
    Effect.sync(() => {
      prefillSsoEmail(root, Redacted.value(email))
      return Component.noop
    })
)

const discoveryCommand = (
  client: SsoAuthClient,
  navigation: SsoNavigation,
  captcha?: CaptchaBinding
) =>
  Command.make("DiscoverSso", { args: { email: Email } }, ({ email }) =>
    Effect.tryPromise((signal) =>
      discoverSso(
        client,
        {
          ...navigation,
          email: Redacted.value(email),
          signal
        },
        captcha?.take
      )
    ).pipe(Effect.orElseSucceed(() => "failed" as const))
  )

export function ssoSignInFromSettings(
  client: SsoAuthClient,
  navigation: SsoNavigation,
  captcha?: CaptchaBinding
) {
  return Effect.gen(function* () {
    const settings = yield* AuthSettings
    const maybeOptions = readSsoOptions(settings)
    if (Option.isNone(maybeOptions) || !maybeOptions.value.emailFirst)
      return Option.none()
    const SignIn = yield* configuredSignIn(captcha)
    const copy = maybeOptions.value.localization
    const auth = settings.localization.auth
    const discover = discoveryCommand(client, navigation, captcha)
    const entry = Def.fragment(
      (h, busy: boolean, maybeError: Option.Option<string>) =>
        card(h, { className: "w-full max-w-sm" }).children(
          cardHeader(h).children(
            cardTitle(h).children(auth.signIn),
            h.p
              .class("text-sm text-muted-foreground")
              .children(copy.emailFirstDescription)
          ),
          cardContent(h).children(
            h.form
              .attrs({ method: "post", "data-sso": "discovery" })
              .class("grid gap-4")
              .on(
                "submit",
                ({ fields }) =>
                  SsoMessage.SubmittedEmail({
                    email: Redacted.make(fields["email"]?.trim() ?? "")
                  }),
                { preventDefault: "always" }
              )
              .children(
                h.label.class("grid gap-2 text-sm font-medium").children(
                  auth.email,
                  h.input
                    .class("h-10 rounded-md border px-3")
                    .attrs({
                      type: "email",
                      name: "email",
                      required: "",
                      autocomplete: "email",
                      disabled: busy ? "" : undefined,
                      placeholder: auth.emailPlaceholder
                    })
                    .on("input", SsoMessage.EditedEmail())
                ),
                captcha &&
                  h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
                Option.isSome(maybeError) &&
                  h.p.attr("role", "alert").children(maybeError.value),
                Button(h, {
                  props: { type: "submit", disabled: busy },
                  loading: busy
                }).children(copy.continueWithEmail)
              )
          )
        )
    )
    const fallback = Def.fragment((h, email: Redacted.Redacted) =>
      h.div
        .class("grid gap-3")
        .onMount(Prefill({ email }))
        .children(
          h.p.attr("role", "status").children(copy.noProvider),
          SignIn(h, {
            key: "sign-in",
            props: h.props,
            onEmit: {
              SignedIn: () =>
                SsoMessage.Continued({
                  event: ChallengeSignInEvent.SignedIn()
                }),
              ChallengeRequired: ({ methods }) =>
                SsoMessage.Continued({
                  event: ChallengeSignInEvent.ChallengeRequired({ methods })
                })
            }
          }),
          Button(h, {
            variant: "secondary",
            onPress: SsoMessage.ChangedEmail()
          }).children(copy.useDifferentEmail)
        )
    )
    const start = Phase.Entry({ error: Option.none() })
    const EmailFirstSignIn = Def.make({
      init: () => start,
      update: {
        EditedEmail: ($) => (Phase.is("Entry")($.model) ? $.set(start) : $),

        SubmittedEmail: ($, { email }) => {
          if (!Phase.is("Entry")($.model)) return $
          const issue = validateEmailAddress(Redacted.value(email), {
            requiredMessage: auth.fieldRequired,
            invalidMessage: auth.invalidEmail
          })
          if (issue)
            return $.set(Phase.Entry({ error: Option.some(issue.message) }))
          return $.set(Phase.Pending({ email })).run(
            discover
              .make({ email })
              .pipe(
                Command.map((outcome) =>
                  SsoMessage.SettledDiscovery({ outcome })
                )
              )
          )
        },

        SettledDiscovery: ($, { outcome }) => {
          if (!Phase.is("Pending")($.model)) return $
          const phases = {
            fallback: Phase.Fallback({ email: $.model.email }),
            failed: Phase.Entry({ error: Option.some(copy.ssoUnavailable) }),
            redirected: Phase.Redirecting()
          }
          return $.set(phases[outcome])
        },

        ChangedEmail: ($) => (Phase.is("Fallback")($.model) ? $.set(start) : $),

        Continued: ($, { event }) => $.emit(event)
      },
      view: (h, model) =>
        Phase.match(model, {
          Entry: ({ error }) => entry(h, false, error),
          Pending: () => entry(h, true, Option.none()),
          Fallback: ({ email }) => fallback(h, email),
          Redirecting: () =>
            h.p.attr("role", "status").children(copy.continueWithSso)
        })
    })

    return Option.some(EmailFirstSignIn)
  })
}
