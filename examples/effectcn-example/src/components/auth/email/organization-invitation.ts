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
  YOU_RE_INVITED_TO_ORGANIZATION: "You're invited to {organizationName}",
  YOU_RE_INVITED: "You're invited",
  ORGANIZATION_LOGO: "Organization logo",
  INVITED_TO_JOIN_ORGANIZATION:
    "{inviterName} ({inviterEmail}) has invited you to join {organizationName} on {appName} as a {role}.",
  ACCEPT_INVITATION: "Accept invitation",
  VIEW_INVITATION: "View invitation",
  OR_COPY_AND_PASTE_URL: "Or copy and paste this URL into your browser:",
  THIS_INVITATION_EXPIRES_IN_HOURS:
    "This invitation expires in {expirationHours} hours.",
  IF_YOU_DIDNT_EXPECT_THIS_INVITATION:
    "If you didn't expect this invitation, you can safely ignore this email."
}
export type OrganizationInvitationEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  url: Schema.String,
  email: Schema.optionalKey(Schema.String),
  inviterName: Schema.optionalKey(Schema.String),
  inviterEmail: Schema.optionalKey(Schema.String),
  organizationName: Schema.optionalKey(Schema.String),
  organizationLogoURL: brandingFields.logoURL,
  role: Schema.optionalKey(Schema.String),
  expirationHours: Schema.optionalKey(Schema.Number),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      YOU_RE_INVITED_TO_ORGANIZATION: Schema.optionalKey(Schema.String),
      YOU_RE_INVITED: Schema.optionalKey(Schema.String),
      ORGANIZATION_LOGO: Schema.optionalKey(Schema.String),
      INVITED_TO_JOIN_ORGANIZATION: Schema.optionalKey(Schema.String),
      ACCEPT_INVITATION: Schema.optionalKey(Schema.String),
      VIEW_INVITATION: Schema.optionalKey(Schema.String),
      OR_COPY_AND_PASTE_URL: Schema.optionalKey(Schema.String),
      THIS_INVITATION_EXPIRES_IN_HOURS: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_EXPECT_THIS_INVITATION: Schema.optionalKey(Schema.String)
    })
  )
})
export type OrganizationInvitationEmailProps = {
  /**
   * URL where the invitee can review and accept the invitation.
   */
  readonly url: string
  /** Email address of the user being invited */
  readonly email?: string
  /** Name of the person who sent the invitation */
  readonly inviterName?: string
  /** Email address of the person who sent the invitation */
  readonly inviterEmail?: string
  /** Name of the organization the user is being invited to */
  readonly organizationName?: string
  /** Organization logo URL(s) - a single string or light/dark variants. */
  readonly organizationLogoURL?: string | { light: string; dark: string }
  /** Role being offered to the invitee (e.g. "member", "admin", "owner") */
  readonly role?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of hours until the invitation expires */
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
   * @remarks `OrganizationInvitationEmailLocalization`
   */
  readonly localization?: Partial<OrganizationInvitationEmailLocalization>
}

export const OrganizationInvitationEmail = Html.component({
  name: "OrganizationInvitationEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { organizationName, expirationHours = 48 } = h.props
    const title = organizationName
      ? copy.YOU_RE_INVITED_TO_ORGANIZATION.replaceAll(
          "{organizationName}",
          () => organizationName
        )
      : copy.YOU_RE_INVITED
    return emailLayout(h, h.props, {
      ...copy,
      preview: title,
      title,
      invitation: {
        ...h.props,
        logoAlt: organizationName || copy.ORGANIZATION_LOGO
      },
      intro: copy.INVITED_TO_JOIN_ORGANIZATION,
      action: copy.ACCEPT_INVITATION,
      expiry: expirationHours
        ? copy.THIS_INVITATION_EXPIRES_IN_HOURS.replaceAll(
            "{expirationHours}",
            String(expirationHours)
          )
        : "",
      notice: copy.IF_YOU_DIDNT_EXPECT_THIS_INVITATION
    })
  }
})

export const renderOrganizationInvitationEmail = (
  props: OrganizationInvitationEmailProps
) =>
  HtmlServer.renderToHtml(OrganizationInvitationEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props)))

export default OrganizationInvitationEmail
