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
  ACCOUNT_DELETION_REQUESTED: "Account deletion requested",
  CONFIRM_ACCOUNT_DELETION: "Confirm account deletion",
  WE_RECEIVED_ACCOUNT_DELETION_REQUEST:
    "We received a request to permanently delete your {appName} account.",
  ACCOUNT: "Account:",
  DELETION_IS_PERMANENT:
    "Deleting your account removes its data permanently. This action cannot be undone.",
  DELETE_MY_ACCOUNT: "Delete my account",
  OR_COPY_AND_PASTE_URL: "Or copy and paste this URL into your browser:",
  THIS_LINK_EXPIRES_IN_HOURS: "This link expires in {expirationHours} hours.",
  IF_YOU_DIDNT_REQUEST_ACCOUNT_DELETION:
    "If you didn't request account deletion, you can safely ignore this email. Your account will remain active."
}
export type DeleteAccountVerificationEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  url: Schema.String,
  email: Schema.optionalKey(Schema.String),
  expirationHours: Schema.optionalKey(Schema.Number),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      ACCOUNT_DELETION_REQUESTED: Schema.optionalKey(Schema.String),
      CONFIRM_ACCOUNT_DELETION: Schema.optionalKey(Schema.String),
      WE_RECEIVED_ACCOUNT_DELETION_REQUEST: Schema.optionalKey(Schema.String),
      ACCOUNT: Schema.optionalKey(Schema.String),
      DELETION_IS_PERMANENT: Schema.optionalKey(Schema.String),
      DELETE_MY_ACCOUNT: Schema.optionalKey(Schema.String),
      OR_COPY_AND_PASTE_URL: Schema.optionalKey(Schema.String),
      THIS_LINK_EXPIRES_IN_HOURS: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_ACCOUNT_DELETION: Schema.optionalKey(Schema.String)
    })
  )
})
export type DeleteAccountVerificationEmailProps = {
  /** Account deletion verification URL sent by Better Auth */
  readonly url: string
  /** Email address of the account scheduled for deletion */
  readonly email?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of hours until the verification link expires */
  readonly expirationHours?: number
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
   * @remarks `DeleteAccountVerificationEmailLocalization`
   */
  readonly localization?: Partial<DeleteAccountVerificationEmailLocalization>
}

export const DeleteAccountVerificationEmail = Html.component({
  name: "DeleteAccountVerificationEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { email, expirationHours = 24 } = h.props
    return emailLayout(h, h.props, {
      ...copy,
      preview: copy.ACCOUNT_DELETION_REQUESTED,
      title: copy.CONFIRM_ACCOUNT_DELETION,
      intro: copy.WE_RECEIVED_ACCOUNT_DELETION_REQUEST,
      rows: [{ label: copy.ACCOUNT, value: email }],
      warning: copy.DELETION_IS_PERMANENT,
      emphasizeWarning: true,
      action: copy.DELETE_MY_ACCOUNT,
      expiry: copy.THIS_LINK_EXPIRES_IN_HOURS.replaceAll(
        "{expirationHours}",
        String(expirationHours)
      ),
      notice: copy.IF_YOU_DIDNT_REQUEST_ACCOUNT_DELETION
    })
  }
})

export const renderDeleteAccountVerificationEmail = (
  props: DeleteAccountVerificationEmailProps
) =>
  HtmlServer.renderToHtml(DeleteAccountVerificationEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "details")))

export default DeleteAccountVerificationEmail
