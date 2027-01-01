import {
  emailOtpPlugin as createEmailOtpPlugin,
  type EmailOtpPluginOptions
} from "@better-auth-ui/core/plugins/email-otp"

export { readEmailOtpOptions } from "@better-auth-ui/effect-ui"
export type { EmailOtpPluginOptions }

// Edit application defaults here; core still normalizes options and localization.
export const emailOtpPlugin = Object.assign(
  (options: EmailOtpPluginOptions = {}) => createEmailOtpPlugin(options),
  { id: createEmailOtpPlugin.id }
)
