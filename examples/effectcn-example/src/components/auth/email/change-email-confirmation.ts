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
  CONFIRM_EMAIL_CHANGE: "Confirm your email change",
  EMAIL_CHANGE_REQUESTED:
    "Someone requested to change the email address for your {appName} account.",
  CURRENT_EMAIL: "Current email:",
  NEW_EMAIL: "New email:",
  APPROVE_EMAIL_CHANGE: "Approve email change",
  OR_COPY_AND_PASTE_URL: "Or copy and paste this URL into your browser:",
  THIS_LINK_EXPIRES_IN_MINUTES:
    "This link expires in {expirationMinutes} minutes.",
  IF_YOU_DIDNT_REQUEST_EMAIL_CHANGE:
    "If you didn't request this change, you can safely ignore this email. Your email address will stay the same."
}
export type ChangeEmailConfirmationEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  url: Schema.String,
  currentEmail: Schema.optionalKey(Schema.String),
  newEmail: Schema.optionalKey(Schema.String),
  expirationMinutes: Schema.optionalKey(Schema.Number),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      CONFIRM_EMAIL_CHANGE: Schema.optionalKey(Schema.String),
      EMAIL_CHANGE_REQUESTED: Schema.optionalKey(Schema.String),
      CURRENT_EMAIL: Schema.optionalKey(Schema.String),
      NEW_EMAIL: Schema.optionalKey(Schema.String),
      APPROVE_EMAIL_CHANGE: Schema.optionalKey(Schema.String),
      OR_COPY_AND_PASTE_URL: Schema.optionalKey(Schema.String),
      THIS_LINK_EXPIRES_IN_MINUTES: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_EMAIL_CHANGE: Schema.optionalKey(Schema.String)
    })
  )
})
export type ChangeEmailConfirmationEmailProps = {
  /** Confirmation URL sent by Better Auth to the user's current email address */
  readonly url: string
  /** User's current email address */
  readonly currentEmail?: string
  /** Requested new email address */
  readonly newEmail?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of minutes until the confirmation link expires */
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
   * @remarks `ChangeEmailConfirmationEmailLocalization`
   */
  readonly localization?: Partial<ChangeEmailConfirmationEmailLocalization>
}

export const ChangeEmailConfirmationEmail = Html.component({
  name: "ChangeEmailConfirmationEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { currentEmail, newEmail, expirationMinutes = 60 } = h.props
    return emailLayout(h, h.props, {
      ...copy,
      preview: copy.CONFIRM_EMAIL_CHANGE,
      title: copy.CONFIRM_EMAIL_CHANGE,
      intro: copy.EMAIL_CHANGE_REQUESTED,
      rows: [
        { label: copy.CURRENT_EMAIL, value: currentEmail },
        { label: copy.NEW_EMAIL, value: newEmail, primary: true }
      ],
      action: copy.APPROVE_EMAIL_CHANGE,
      expiry: copy.THIS_LINK_EXPIRES_IN_MINUTES.replaceAll(
        "{expirationMinutes}",
        String(expirationMinutes)
      ),
      notice: copy.IF_YOU_DIDNT_REQUEST_EMAIL_CHANGE
    })
  }
})

export const renderChangeEmailConfirmationEmail = (
  props: ChangeEmailConfirmationEmailProps
) =>
  HtmlServer.renderToHtml(ChangeEmailConfirmationEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "details")))

export default ChangeEmailConfirmationEmail
