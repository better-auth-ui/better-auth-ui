import { Effect, Schema } from "effect"
import { Html, HtmlServer } from "effect/ui/html"
import {
  type EmailClassNames,
  type EmailColors,
  type EmailProps,
  emailDocument,
  emailHead,
  emailLayout,
  sharedEmailFields,
  sharedLocalizationFields
} from "./email-layout"

const localization = {
  YOUR_VERIFICATION_CODE_IS_CODE:
    "Your verification code is {verificationCode}",
  LOGO: "Logo",
  VERIFY_YOUR_EMAIL: "Verify your email",
  WE_NEED_TO_VERIFY_YOUR_EMAIL_ADDRESS:
    "We need to verify your email address {email} before you can access your {appName} account. Enter the code below in your open browser window.",
  THIS_CODE_EXPIRES_IN_MINUTES:
    "This code expires in {expirationMinutes} minutes.",
  EMAIL_SENT_BY: "Email sent by {appName}.",
  IF_YOU_DIDNT_REQUEST_THIS_EMAIL:
    "If you didn't request this email, you can safely ignore it. Someone else might have typed your email address by mistake.",
  POWERED_BY_BETTER_AUTH: "Powered by {betterAuth}"
}
export type OtpEmailEmailLocalization = typeof localization

const Props = Schema.Struct({
  verificationCode: Schema.String,
  ...sharedEmailFields,
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      YOUR_VERIFICATION_CODE_IS_CODE: Schema.optionalKey(Schema.String),
      VERIFY_YOUR_EMAIL: Schema.optionalKey(Schema.String),
      WE_NEED_TO_VERIFY_YOUR_EMAIL_ADDRESS: Schema.optionalKey(Schema.String),
      THIS_CODE_EXPIRES_IN_MINUTES: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_THIS_EMAIL: Schema.optionalKey(Schema.String)
    })
  )
})
export type OtpEmailProps = {
  /** The one-time verification code to display */
  readonly verificationCode: string
  /** Email address being verified */
  readonly email?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of minutes until the verification code expires */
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
   * @remarks `OtpEmailEmailLocalization`
   */
  readonly localization?: Partial<OtpEmailEmailLocalization>
}

export const OtpEmail = Html.component({
  name: "OtpEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { verificationCode, expirationMinutes = 10 } = h.props
    return emailLayout(
      h,
      { ...h.props, expirationMinutes },
      {
        ...copy,
        preview: copy.YOUR_VERIFICATION_CODE_IS_CODE.replaceAll(
          "{verificationCode}",
          () => verificationCode
        ),
        title: copy.VERIFY_YOUR_EMAIL,
        intro: copy.WE_NEED_TO_VERIFY_YOUR_EMAIL_ADDRESS,
        verificationCode,
        notice: copy.IF_YOU_DIDNT_REQUEST_THIS_EMAIL
      }
    )
  }
})

export const renderOtpEmail = (props: OtpEmailProps) =>
  HtmlServer.renderToHtml(OtpEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "otp")))

export default OtpEmail
