import { emailOtpLocalization } from "@better-auth-ui/core/plugins/email-otp"
import {
  emailOtpPlugin,
  type EmailOtpPluginOptions
} from "./components/auth/email-otp-plugin.ts"
import { Record, Schema } from "effect"
import { baseAuthViewPaths, slugPattern } from "./organization-route-config.ts"
import { isCleanPage } from "./password-recovery-otp-route.ts"

export type EmailOtpDocumentOptions = EmailOtpPluginOptions & {
  readonly requireEmailVerification?: boolean
  readonly emailAndPasswordEnabled?: boolean
}

const Configuration = Schema.Struct({
  path: Schema.optionalKey(Schema.String),
  otpLength: Schema.optionalKey(Schema.Number),
  signIn: Schema.optionalKey(Schema.Boolean),
  emailVerification: Schema.optionalKey(Schema.Boolean),
  passwordReset: Schema.optionalKey(Schema.Boolean),
  changeEmail: Schema.optionalKey(Schema.Boolean),
  verifyCurrentEmail: Schema.optionalKey(Schema.Boolean),
  disableSignUp: Schema.optionalKey(Schema.Boolean),
  requireEmailVerification: Schema.optionalKey(Schema.Boolean),
  emailAndPasswordEnabled: Schema.optionalKey(Schema.Boolean),
  localization: Schema.optionalKey(
    Schema.Struct(
      Record.map(emailOtpLocalization, () => Schema.optionalKey(Schema.String))
    )
  )
})

const reserved = new Set<string>([
  ...Object.values(baseAuthViewPaths),
  "forgot-password",
  "reset-password",
  "accept-invitation"
])

export function resolveEmailOtpDocumentOptions(options: unknown) {
  const publicOptions = Schema.decodeUnknownSync(Configuration)(options)
  const path = emailOtpPlugin(publicOptions).viewPaths.auth.emailOtp
  if (
    path.match(slugPattern)?.[0] !== path ||
    path.length > 64 ||
    reserved.has(path)
  ) {
    throw new Error("Invalid email OTP view path")
  }
  return { ...publicOptions, path }
}

export function readEmailOtpDocumentOptions(element: HTMLElement) {
  const input: unknown = JSON.parse(
    element.dataset["emailOtpOptions"] ?? "false"
  )
  return input === false ? undefined : resolveEmailOtpDocumentOptions(input)
}

export function emailOtpDocumentHref(
  options: EmailOtpDocumentOptions | undefined
) {
  if (!options) {
    return undefined
  }
  const configured = resolveEmailOtpDocumentOptions(options)
  return configured.signIn === false ? undefined : `/auth/${configured.path}`
}

export function isEmailOtpPage(url: URL, href: string | undefined) {
  return href !== undefined && isCleanPage(url, href)
}
