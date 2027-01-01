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
  YOUR_PASSWORD_HAS_BEEN_CHANGED: "Your password has been changed",
  PASSWORD_CHANGED_SUCCESSFULLY: "Password changed successfully",
  PASSWORD_FOR_YOUR_ACCOUNT_CHANGED:
    "The password for your {appName} account {userEmail} has been changed successfully.",
  CHANGED_AT: "Changed at",
  IF_YOU_MADE_THIS_CHANGE:
    "If you made this change, you can safely ignore this email. Your account is secure.",
  I_DIDNT_MAKE_THIS_CHANGE: "I didn't make this change",
  IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE:
    "If you didn't authorize this change, please contact support immediately {supportEmail} to secure your account."
}
export type PasswordChangedEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  email: Schema.optionalKey(Schema.String),
  timestamp: Schema.optionalKey(Schema.String),
  secureAccountURL: Schema.optionalKey(Schema.String),
  supportEmail: Schema.optionalKey(Schema.String),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      YOUR_PASSWORD_HAS_BEEN_CHANGED: Schema.optionalKey(Schema.String),
      PASSWORD_CHANGED_SUCCESSFULLY: Schema.optionalKey(Schema.String),
      PASSWORD_FOR_YOUR_ACCOUNT_CHANGED: Schema.optionalKey(Schema.String),
      CHANGED_AT: Schema.optionalKey(Schema.String),
      IF_YOU_MADE_THIS_CHANGE: Schema.optionalKey(Schema.String),
      I_DIDNT_MAKE_THIS_CHANGE: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE: Schema.optionalKey(Schema.String)
    })
  )
})
export type PasswordChangedEmailProps = {
  /** Email address of the user account */
  readonly email?: string
  /** Timestamp when the password was changed */
  readonly timestamp?: string
  /** URL to secure the account if unauthorized change occurred */
  readonly secureAccountURL?: string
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
   * @remarks `PasswordChangedEmailLocalization`
   */
  readonly localization?: Partial<PasswordChangedEmailLocalization>
}

export const PasswordChangedEmail = Html.component({
  name: "PasswordChangedEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { timestamp, secureAccountURL, supportEmail } = h.props
    return emailLayout(
      h,
      { ...h.props, url: secureAccountURL ?? "" },
      {
        ...copy,
        preview: copy.YOUR_PASSWORD_HAS_BEEN_CHANGED,
        title: copy.PASSWORD_CHANGED_SUCCESSFULLY,
        intro: copy.PASSWORD_FOR_YOUR_ACCOUNT_CHANGED.replaceAll(
          "{userEmail}",
          "{email}"
        ),
        rows: [{ label: `${copy.CHANGED_AT}:`, value: timestamp }],
        warning: copy.IF_YOU_MADE_THIS_CHANGE,
        action: copy.I_DIDNT_MAKE_THIS_CHANGE,
        expiry: "",
        supportEmail,
        notice: copy.IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE
      }
    )
  }
})

export const renderPasswordChangedEmail = (props: PasswordChangedEmailProps) =>
  HtmlServer.renderToHtml(PasswordChangedEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "details")))

export default PasswordChangedEmail
