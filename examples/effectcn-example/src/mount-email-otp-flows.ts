import { AuthSettings, readEmailOtpOptions } from "@better-auth-ui/effect-ui"
import { signInFromSettings } from "./components/auth/sign-in-with-username"
import {
  ChallengeSignInEvent,
  SignInProps
} from "./components/auth/sign-in/definition"
import { Effect, Layer, Match, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { AuthRedirect } from "./components/auth/auth-redirect"
import {
  ResetLinkSent,
  ResetLinkSentEvent
} from "./components/auth/reset-link-sent"
import { launcherLink } from "./launcher-auth"
import { accountVerifyEmailOtpFromSettings } from "./components/auth/verify-email-otp"
import {
  verifyEmailOtpFromSettings,
  verifyEmailContinuation
} from "./components/auth/email-otp/verify-email-otp"
import {
  forgotPasswordOtpFromSettings,
  ForgotPasswordOtpEvent
} from "./components/auth/email-otp/forgot-password-otp"
import {
  resetPasswordOtpFromSettings,
  ResetPasswordOtpEvent
} from "./components/auth/email-otp/reset-password-otp"
import { emailRecoveryContinuation } from "./components/auth/email-otp/email-recovery-continuation"
import { baseAuthViewPaths } from "./organization-route-config"
import { publicSignInPath } from "./public-navigation-meta"
import { isCleanPage } from "./password-recovery-otp-route"
import { forgotOtpHref, resetOtpHref } from "./email-otp-flow-layers"
import type { ExampleAuthRoot } from "./two-factor-root"

export const verifyOtpHref = `/auth/${baseAuthViewPaths.verifyEmail}`
const verify = verifyEmailContinuation(verifyOtpHref)
const recovery = emailRecoveryContinuation(resetOtpHref)
const facts = {
  AccountVerified: {},
  Verified: {},
  ChangedEmail: {},
  RequestAcknowledged: { email: Schema.Redacted(Schema.String) }
}
const Message = UiSchema.TaggedEnum({
  SelectedAccount: {},
  SelectedManual: {},
  ...facts
})
const Event = UiSchema.TaggedEnum(facts)
const guard = Html.component({
  name: "EmailOtpVerificationRoute",
  props: Schema.Struct({
    signInHref: Schema.String,
    pendingEmail: Schema.optional(Schema.Redacted(Schema.String))
  }),
  model: Schema.Literals(["checking", "account", "manual"]),
  message: Message,
  events: Event,
  restore: false
})
const verificationPage = Effect.gen(function* () {
  const AccountVerification = yield* accountVerifyEmailOtpFromSettings
  const manual = yield* verifyEmailOtpFromSettings
  return Option.map(manual, (Manual) =>
    guard.make({
      init: () => "checking",
      update: {
        SelectedAccount: () => "account",
        SelectedManual: () => "manual",
        AccountVerified: ($) => $.emit(Event.AccountVerified()),
        Verified: ($) => $.emit(Event.Verified()),
        ChangedEmail: ($) => $.emit(Event.ChangedEmail()),
        RequestAcknowledged: ($, { email }) =>
          $.emit(Event.RequestAcknowledged({ email }))
      },
      view: (h, model) =>
        Match.value(model).pipe(
          Match.when("checking", () =>
            AuthRedirect(h, {
              props: {},
              onEmit: {
                Continue: () => Message.SelectedAccount(),
                SignIn: () => Message.SelectedManual()
              }
            })
          ),
          Match.when("account", () =>
            AccountVerification(h, {
              props: {},
              onEmit: { Verified: () => Message.AccountVerified() }
            })
          ),
          Match.when("manual", () =>
            Manual(h, {
              props: h.props,
              onEmit: {
                Verified: () => Message.Verified(),
                ChangedEmail: () => Message.ChangedEmail(),
                RequestAcknowledged: ({ email }) =>
                  Message.RequestAcknowledged({ email })
              }
            })
          ),
          Match.exhaustive
        )
    })
  )
})

export function mountEmailOtpFlows(
  container: HTMLElement,
  root: ExampleAuthRoot,
  url: URL,
  launcherUrl?: URL
) {
  const link = (href: string) =>
    launcherUrl ? launcherLink(launcherUrl, href) : href
  const signInHref = link(publicSignInPath)
  if (launcherUrl && url.pathname === "/auth/reset-link-sent") {
    document.title = "Check your email · EffectCN Example"
    BrowserHost.mount(ResetLinkSent, {}, container, {
      head: false,
      onEmit: ResetLinkSentEvent.match({
        ReturnRequested: () => {
          window.location.assign(link(forgotOtpHref))
        },
        SignInRequested: () => {
          window.location.assign(signInHref)
        }
      })
    }).pipe(Layer.launch, Effect.runFork)
    return true
  }
  const flows = root.emailOtpFlows
  if (!flows) return false
  if (flows.verification && isCleanPage(url, verifyOtpHref)) {
    document.title = "Verify Email · EffectCN Example"
    verificationPage.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(
              component,
              { signInHref, pendingEmail: verify.read() },
              container,
              {
                onEmit: Event.match({
                  AccountVerified: () => {
                    verify.clear()
                    window.location.replace("/settings/account")
                  },
                  Verified: () => {
                    verify.clear()
                  },
                  ChangedEmail: () => {
                    verify.clear()
                  },
                  RequestAcknowledged: ({ email }) => {
                    verify.remember(email)
                  }
                })
              }
            )
        })
      ),
      Layer.unwrap,
      Layer.provide(Layer.merge(root.settings, flows.verification)),
      Layer.launch,
      Effect.runFork
    )
    return true
  }
  if (!flows.recovery) return false
  const forgot = isCleanPage(url, forgotOtpHref)
  if (!forgot && !isCleanPage(url, resetOtpHref)) return false
  document.title = `${forgot ? "Forgot Password" : "Reset Password"} · EffectCN Example`
  const layer = Layer.merge(root.settings, flows.recovery)
  if (forgot) {
    recovery.clear()
    forgotPasswordOtpFromSettings.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(component, { signInHref }, container, {
              onEmit: ForgotPasswordOtpEvent.match({
                RequestAcknowledged: ({ email }) => {
                  recovery.remember(email)
                  window.location.assign(link(resetOtpHref))
                }
              })
            })
        })
      ),
      Layer.unwrap,
      Layer.provide(layer),
      Layer.launch,
      Effect.runFork
    )
  } else {
    resetPasswordOtpFromSettings.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(
              component,
              { signInHref, email: recovery.read() },
              container,
              {
                onEmit: ResetPasswordOtpEvent.match({
                  PasswordReset: () => {
                    recovery.clear()
                    window.location.replace(signInHref)
                  }
                })
              }
            )
        })
      ),
      Layer.unwrap,
      Layer.provide(layer),
      Layer.launch,
      Effect.runFork
    )
  }
  return true
}

/** Public-router and document entries use the same explicit link. Leave guarded routes to the server. */
export const createSignInFlow = (launcher: boolean) =>
  Effect.gen(function* () {
    const SignIn = yield* signInFromSettings
    const settings = yield* AuthSettings
    const enabled = Option.exists(
      readEmailOtpOptions(settings),
      (options) => options.emailVerification
    )
    return Html.component({
      name: "EmailOtpSignInPage",
      props: SignInProps,
      model: Schema.Null,
      events: ChallengeSignInEvent,
      message: ChallengeSignInEvent,
      restore: false
    }).make({
      init: () => null,
      update: {
        SignedIn: ($) => $.emit(ChallengeSignInEvent.SignedIn()),
        ChallengeRequired: ($, { methods }) =>
          $.emit(ChallengeSignInEvent.ChallengeRequired({ methods }))
      },
      view: (h) => {
        const form = SignIn(h, {
          props: h.props,
          onEmit: {
            SignedIn: () => ChallengeSignInEvent.SignedIn(),
            ChallengeRequired: ({ methods }) =>
              ChallengeSignInEvent.ChallengeRequired({ methods })
          }
        })
        // The launcher exposes verification through its dedicated route, not the guest form.
        return enabled && !launcher
          ? h.div
              .class("grid w-full max-w-sm gap-3")
              .children(
                form,
                h.a
                  .attr("href", verifyOtpHref)
                  .class("text-center text-sm underline")
                  .children(settings.localization.auth.verifyEmail)
              )
          : form
      }
    })
  })

export const flowSignInFromSettings = createSignInFlow(false)
