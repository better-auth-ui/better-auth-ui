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
  VERIFY_YOUR_EMAIL_ADDRESS: "Verify your email address",
  VERIFY_EMAIL_ADDRESS: "Verify email address",
  CLICK_BUTTON_TO_VERIFY_EMAIL:
    "Click the button below to verify your email address {emailAddress} for your {appName} account.",
  IF_YOU_DIDNT_REQUEST_THIS_EMAIL:
    "If you didn't request this email, you can safely ignore it. Someone else might have typed your email address by mistake."
}
export type EmailVerificationEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...EmailProps.fields,
  localization: Schema.optionalKey(
    Schema.Struct({
      ...localizationFields,
      VERIFY_YOUR_EMAIL_ADDRESS: Schema.optionalKey(Schema.String),
      VERIFY_EMAIL_ADDRESS: Schema.optionalKey(Schema.String),
      CLICK_BUTTON_TO_VERIFY_EMAIL: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_THIS_EMAIL: Schema.optionalKey(Schema.String)
    })
  )
})
export type EmailVerificationEmailProps = {
  /** Verification URL that users must click to verify their email */
  readonly url: string
  /** Email address being verified */
  readonly email?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of minutes until the verification link expires */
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
   * @remarks `EmailVerificationEmailLocalization`
   */
  readonly localization?: Partial<EmailVerificationEmailLocalization>
}

export const EmailVerificationEmail = Html.component({
  name: "EmailVerificationEmail",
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
      preview: copy.VERIFY_YOUR_EMAIL_ADDRESS,
      title: copy.VERIFY_EMAIL_ADDRESS,
      intro: copy.CLICK_BUTTON_TO_VERIFY_EMAIL,
      action: copy.VERIFY_EMAIL_ADDRESS,
      notice: copy.IF_YOU_DIDNT_REQUEST_THIS_EMAIL
    })
  }
})

export const renderEmailVerificationEmail = (
  props: EmailVerificationEmailProps
) =>
  HtmlServer.renderToHtml(EmailVerificationEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props)))

export default EmailVerificationEmail
