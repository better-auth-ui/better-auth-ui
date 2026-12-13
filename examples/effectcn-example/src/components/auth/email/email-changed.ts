import { Effect, Schema } from "effect"
import { Html, HtmlServer } from "effect/ui/html"
import {
  sharedLocalization,
  brandingFields,
  type EmailClassNames,
  type EmailColors,
  type EmailProps,
  emailDocument,
  emailHead,
  emailLayout,
  sharedLocalizationFields
} from "./email-layout"

const localization = {
  ...sharedLocalization,
  YOUR_EMAIL_ADDRESS_HAS_BEEN_CHANGED: "Your email address has been changed",
  EMAIL_ADDRESS_CHANGED: "Email address changed",
  EMAIL_ADDRESS_FOR_YOUR_ACCOUNT_CHANGED:
    "The email address for your {appName} account has been changed.",
  PREVIOUS_EMAIL: "Previous email:",
  NEW_EMAIL: "New email:",
  IF_YOU_MADE_THIS_CHANGE:
    "If you made this change, you can safely ignore this email.",
  I_DIDNT_MAKE_THIS_CHANGE: "I didn't make this change",
  IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE:
    "If you didn't authorize this change, please contact support immediately {supportEmail} to secure your account."
}
export type EmailChangedEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  oldEmail: Schema.optionalKey(Schema.String),
  newEmail: Schema.optionalKey(Schema.String),
  revertURL: Schema.optionalKey(Schema.String),
  supportEmail: Schema.optionalKey(Schema.String),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      YOUR_EMAIL_ADDRESS_HAS_BEEN_CHANGED: Schema.optionalKey(Schema.String),
      EMAIL_ADDRESS_CHANGED: Schema.optionalKey(Schema.String),
      EMAIL_ADDRESS_FOR_YOUR_ACCOUNT_CHANGED: Schema.optionalKey(Schema.String),
      PREVIOUS_EMAIL: Schema.optionalKey(Schema.String),
      NEW_EMAIL: Schema.optionalKey(Schema.String),
      IF_YOU_MADE_THIS_CHANGE: Schema.optionalKey(Schema.String),
      I_DIDNT_MAKE_THIS_CHANGE: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE: Schema.optionalKey(Schema.String)
    })
  )
})
export type EmailChangedEmailProps = {
  /** The previous email address that was changed */
  readonly oldEmail?: string
  /** The new email address */
  readonly newEmail?: string
  /** URL to revert the email change if unauthorized */
  readonly revertURL?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Support email address for security concerns */
  readonly supportEmail?: string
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
   * @remarks `EmailChangedEmailLocalization`
   */
  readonly localization?: Partial<EmailChangedEmailLocalization>
}

export const EmailChangedEmail = Html.component({
  name: "EmailChangedEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { oldEmail, newEmail, revertURL, supportEmail } = h.props
    return emailLayout(
      h,
      { ...h.props, url: revertURL ?? "" },
      {
        ...copy,
        preview: copy.YOUR_EMAIL_ADDRESS_HAS_BEEN_CHANGED,
        title: copy.EMAIL_ADDRESS_CHANGED,
        intro: copy.EMAIL_ADDRESS_FOR_YOUR_ACCOUNT_CHANGED,
        rows: [
          { label: copy.PREVIOUS_EMAIL, value: oldEmail },
          { label: copy.NEW_EMAIL, value: newEmail, primary: true }
        ],
        warning: copy.IF_YOU_MADE_THIS_CHANGE,
        action: copy.I_DIDNT_MAKE_THIS_CHANGE,
        expiry: "",
        supportEmail,
        notice: copy.IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE
      }
    )
  }
})

export const renderEmailChangedEmail = (props: EmailChangedEmailProps) =>
  HtmlServer.renderToHtml(EmailChangedEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "details")))

export default EmailChangedEmail
