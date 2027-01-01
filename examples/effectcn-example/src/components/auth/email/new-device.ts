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

const Device = Schema.Struct({
  browser: Schema.optionalKey(Schema.String),
  os: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  ipAddress: Schema.optionalKey(Schema.String),
  timestamp: Schema.optionalKey(Schema.String)
})
export type DeviceInfo = typeof Device.Type

const localization = {
  ...sharedLocalization,
  NEW_SIGN_IN_DETECTED: "New sign-in detected",
  NEW_SIGN_IN_TO_YOUR_ACCOUNT:
    "We detected a new sign-in to your {appName} account {userEmail} from a device we don't recognize.",
  DEVICE_DETAILS: "Device details",
  BROWSER: "Browser",
  OPERATING_SYSTEM: "Operating System",
  LOCATION: "Location",
  IP_ADDRESS: "IP Address",
  TIME: "Time",
  IF_THIS_WAS_YOU:
    "If this was you, you can safely ignore this email. If you don't recognize this activity, please secure your account immediately.",
  SECURE_MY_ACCOUNT: "Secure my account",
  IF_YOU_DIDNT_SIGN_IN:
    "If you didn't sign in, please contact support immediately {supportEmail} to secure your account."
}
export type NewDeviceEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...brandingFields,
  userEmail: Schema.optionalKey(Schema.String),
  deviceInfo: Schema.optionalKey(Device),
  secureAccountLink: Schema.optionalKey(Schema.String),
  supportEmail: Schema.optionalKey(Schema.String),
  localization: Schema.optionalKey(
    Schema.Struct({
      ...sharedLocalizationFields,
      NEW_SIGN_IN_DETECTED: Schema.optionalKey(Schema.String),
      NEW_SIGN_IN_TO_YOUR_ACCOUNT: Schema.optionalKey(Schema.String),
      DEVICE_DETAILS: Schema.optionalKey(Schema.String),
      BROWSER: Schema.optionalKey(Schema.String),
      OPERATING_SYSTEM: Schema.optionalKey(Schema.String),
      LOCATION: Schema.optionalKey(Schema.String),
      IP_ADDRESS: Schema.optionalKey(Schema.String),
      TIME: Schema.optionalKey(Schema.String),
      IF_THIS_WAS_YOU: Schema.optionalKey(Schema.String),
      SECURE_MY_ACCOUNT: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_SIGN_IN: Schema.optionalKey(Schema.String)
    })
  )
})
export type NewDeviceEmailProps = {
  /** Email address of the user account */
  readonly userEmail?: string
  /** Information about the device that signed in
   * @remarks `DeviceInfo`
   */
  readonly deviceInfo?: DeviceInfo
  /** URL to secure the account if unauthorized access is suspected */
  readonly secureAccountLink?: string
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
   * @remarks `NewDeviceEmailLocalization`
   */
  readonly localization?: Partial<NewDeviceEmailLocalization>
}

export const NewDeviceEmail = Html.component({
  name: "NewDeviceEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { userEmail, deviceInfo, secureAccountLink, supportEmail } = h.props
    return emailLayout(
      h,
      { ...h.props, email: userEmail ?? "", url: secureAccountLink ?? "" },
      {
        ...copy,
        preview: copy.NEW_SIGN_IN_DETECTED,
        title: copy.NEW_SIGN_IN_DETECTED,
        intro: copy.NEW_SIGN_IN_TO_YOUR_ACCOUNT.replaceAll(
          "{userEmail}",
          "{email}"
        ),
        detailTitle: deviceInfo && `${copy.DEVICE_DETAILS}:`,
        rows: [
          { label: copy.BROWSER, value: deviceInfo?.browser },
          { label: copy.OPERATING_SYSTEM, value: deviceInfo?.os },
          { label: copy.LOCATION, value: deviceInfo?.location },
          { label: copy.IP_ADDRESS, value: deviceInfo?.ipAddress },
          { label: copy.TIME, value: deviceInfo?.timestamp }
        ],
        warning: copy.IF_THIS_WAS_YOU,
        action: copy.SECURE_MY_ACCOUNT,
        expiry: "",
        supportEmail,
        notice: copy.IF_YOU_DIDNT_SIGN_IN
      }
    )
  }
})

export const renderNewDeviceEmail = (props: NewDeviceEmailProps) =>
  HtmlServer.renderToHtml(NewDeviceEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props, "details")))

export default NewDeviceEmail
