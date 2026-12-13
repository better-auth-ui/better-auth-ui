import {
  requestPhoneNumberPasswordResetLayer,
  resetPhoneNumberPasswordLayer
} from "@better-auth-ui/effect-ui"
import { Effect, Layer, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  forgotPhoneNumberPasswordFromSettings,
  ForgotPhoneNumberPasswordEvent
} from "./components/auth/phone-number/forgot-phone-number-password"
import {
  resetPhoneNumberPasswordFromSettings,
  ResetPhoneNumberPasswordEvent
} from "./components/auth/phone-number/reset-phone-number-password"
import { phonePasswordContinuation } from "./components/auth/phone-number/phone-password-continuation"
import { isCleanPage } from "./password-recovery-otp-route"
import { phoneNumberSignInHref } from "./phone-number-root"
import type { ExampleAuthRoot } from "./two-factor-root"

export function mountPhoneRecovery(
  container: HTMLElement,
  root: ExampleAuthRoot,
  url: URL
) {
  const phone = root.phoneNumber
  if (!phone) return false
  const paths = phone.options.enabledViewPaths
  const forgotHref = phoneNumberSignInHref(paths.phoneNumberForgotPassword)
  const resetHref = phoneNumberSignInHref(paths.phoneNumberResetPassword)
  if (!forgotHref || !resetHref) return false
  const forgot = isCleanPage(url, forgotHref)
  if (!forgot && !isCleanPage(url, resetHref)) return false

  const continuation = phonePasswordContinuation(resetHref)
  const signInHref = phone.signInHref ?? "/auth/sign-in"
  const labels = phone.options.localization
  document.title = `${forgot ? labels.forgotPassword : labels.resetPassword} · EffectCN Example`
  if (forgot) {
    continuation.clear()
    forgotPhoneNumberPasswordFromSettings.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(component, { signInHref }, container, {
              onEmit: ForgotPhoneNumberPasswordEvent.match({
                RequestAcknowledged: ({ phoneNumber }) => {
                  continuation.remember(phoneNumber)
                  window.location.assign(resetHref)
                }
              })
            })
        })
      ),
      Layer.unwrap,
      Layer.provide(
        Layer.merge(
          root.settings,
          requestPhoneNumberPasswordResetLayer(phone.client)
        )
      ),
      Layer.launch,
      Effect.runFork
    )
  } else {
    resetPhoneNumberPasswordFromSettings.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(
              component,
              { phoneNumber: continuation.read() },
              container,
              {
                onEmit: ResetPhoneNumberPasswordEvent.match({
                  PasswordReset: () => {
                    continuation.clear()
                    window.location.replace(signInHref)
                  }
                })
              }
            )
        })
      ),
      Layer.unwrap,
      Layer.provide(
        Layer.merge(root.settings, resetPhoneNumberPasswordLayer(phone.client))
      ),
      Layer.launch,
      Effect.runFork
    )
  }
  return true
}
