import {
  emailOtpLocalization,
  emailOtpPlugin
} from "@better-auth-ui/core/plugins/email-otp"
import { Array, Option, Record, Schema } from "effect"
import type { AuthSettings } from "./auth-layer"

export {
  emailOtpPlugin,
  emailOtpLocalization,
  type EmailOtpLocalization,
  type EmailOtpPluginOptions
} from "@better-auth-ui/core/plugins/email-otp"

const Resolved = Schema.Struct({
  localization: Schema.Struct(
    Record.map(emailOtpLocalization, () => Schema.String)
  ),
  otpLength: Schema.Number,
  signIn: Schema.Boolean,
  emailVerification: Schema.Boolean,
  passwordReset: Schema.Boolean,
  changeEmail: Schema.Boolean,
  verifyCurrentEmail: Schema.Boolean,
  disableSignUp: Schema.Boolean,
  viewPaths: Schema.Struct({ auth: Schema.Struct({ emailOtp: Schema.String }) })
})

function withEnabledViewPaths(options: typeof Resolved.Type) {
  return {
    ...options,
    enabledViewPaths: {
      ...(options.signIn && { emailOtp: options.viewPaths.auth.emailOtp })
    }
  }
}

export type EmailOtpOptions = ReturnType<typeof withEnabledViewPaths>

export function readEmailOtpOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<EmailOtpOptions> {
  return Array.findFirst(
    settings.plugins,
    ({ id }) => id === emailOtpPlugin.id
  ).pipe(
    Option.map(Schema.decodeUnknownSync(Resolved)),
    Option.map(withEnabledViewPaths)
  )
}
