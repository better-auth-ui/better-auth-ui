import {
  requestEntryEmailOtpLayer,
  verifySignUpEmailOtpLayer,
  sendVerificationOtpLayer,
  verifyEmailOtpLayer,
  requestPasswordResetOtpLayer,
  resetPasswordOtpLayer,
  sessionStatusLayer,
  type EmailOtpOptions
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Layer } from "effect"

export const forgotOtpHref = "/auth/forgot-password"
export const resetOtpHref = "/auth/reset-password"
export function emailOtpFlowLayers(options: EmailOtpOptions) {
  if (!options.passwordReset && !options.emailVerification) return undefined
  const client = createAuthClient({ plugins: [emailOTPClient()] })
  return {
    recovery: options.passwordReset
      ? Layer.merge(
          requestPasswordResetOtpLayer(client),
          resetPasswordOtpLayer(client)
        )
      : undefined,
    verification: options.emailVerification
      ? Layer.mergeAll(
          requestEntryEmailOtpLayer(client),
          verifySignUpEmailOtpLayer(client),
          sessionStatusLayer(client),
          sendVerificationOtpLayer(client),
          verifyEmailOtpLayer(client)
        )
      : undefined
  }
}
