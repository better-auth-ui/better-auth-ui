import { Effect, Schema } from "effect"
import { Html, HtmlServer } from "effect/ui/html"
import {
  commonLocalization,
  type EmailClassNames,
  type EmailColors,
  EmailProps,
  emailDocument,
  emailHead,
  emailLayout,
  localizationFields
} from "./email-layout"

const localization = {
  ...commonLocalization,
  RESET_YOUR_PASSWORD: "Reset your password",
  RESET_PASSWORD: "Reset password",
  WE_RECEIVED_REQUEST_TO_RESET_PASSWORD:
    "We received a request to reset the password for your {appName} account {email}.",
  IF_YOU_DIDNT_REQUEST_PASSWORD_RESET:
    "If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged."
}
export type ResetPasswordEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...EmailProps.fields,
  localization: Schema.optionalKey(
    Schema.Struct({
      ...localizationFields,
      RESET_YOUR_PASSWORD: Schema.optionalKey(Schema.String),
      RESET_PASSWORD: Schema.optionalKey(Schema.String),
      WE_RECEIVED_REQUEST_TO_RESET_PASSWORD: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_PASSWORD_RESET: Schema.optionalKey(Schema.String)
    })
  )
})
export type ResetPasswordEmailProps = {
  /** Password reset URL that users must click to reset their password */
  readonly url: string
  /** Email address of the user requesting password reset */
  readonly email?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of minutes until the reset link expires */
  readonly expirationMinutes?: number
  /** Logo URL(s) - a single string or light/dark variants. If omitted, no logo is shown. */
  readonly logoURL?: string | { light: string; dark: string }
  /**
   * Custom CSS class names for styling specific parts of the email
   * @remarks `EmailClassNames`
   */
  readonly classNames?: EmailClassNames
  /**
   * Custom color scheme for light and dark modes
   * @remarks `EmailColors`
   */
  readonly colors?: EmailColors
  /** Whether to show the "Powered by better-auth" footer */
  readonly poweredBy?: boolean
  /** Whether to enable dark mode support */
  readonly darkMode?: boolean
  /** Optional title and metadata for the email head */
  readonly head?: NonNullable<(typeof EmailProps.Type)["head"]>
  /**
   * Localization overrides for customizing email text
   * @remarks `ResetPasswordEmailLocalization`
   */
  readonly localization?: Partial<ResetPasswordEmailLocalization>
}

export const ResetPasswordEmail = Html.component({
  name: "ResetPasswordEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    return emailLayout(h, h.props, {
      ...copy,
      preview: copy.RESET_YOUR_PASSWORD,
      title: copy.RESET_YOUR_PASSWORD,
      intro: copy.WE_RECEIVED_REQUEST_TO_RESET_PASSWORD,
      action: copy.RESET_PASSWORD,
      notice: copy.IF_YOU_DIDNT_REQUEST_PASSWORD_RESET
    })
  }
})

export const renderResetPasswordEmail = (props: ResetPasswordEmailProps) =>
  HtmlServer.renderToHtml(ResetPasswordEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props)))

export default ResetPasswordEmail
