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
  SIGN_IN_TO_APP_NAME: "Sign in to {appName}",
  SIGN_IN_TO_YOUR_ACCOUNT: "Sign in to your account",
  YOUR_ACCOUNT: "your account",
  CLICK_BUTTON_TO_SIGN_IN:
    "Click the button below to sign in to your account {emailAddress}.",
  IF_YOU_DIDNT_REQUEST_THIS_EMAIL:
    "If you didn't request this email, you can safely ignore it. Someone else might have typed your email address by mistake."
}
export type MagicLinkEmailLocalization = typeof localization

const Props = Schema.Struct({
  ...EmailProps.fields,
  localization: Schema.optionalKey(
    Schema.Struct({
      ...localizationFields,
      SIGN_IN_TO_APP_NAME: Schema.optionalKey(Schema.String),
      SIGN_IN_TO_YOUR_ACCOUNT: Schema.optionalKey(Schema.String),
      YOUR_ACCOUNT: Schema.optionalKey(Schema.String),
      CLICK_BUTTON_TO_SIGN_IN: Schema.optionalKey(Schema.String),
      IF_YOU_DIDNT_REQUEST_THIS_EMAIL: Schema.optionalKey(Schema.String)
    })
  )
})
export type MagicLinkEmailProps = {
  /** Magic link URL for passwordless authentication */
  readonly url: string
  /** Email address of the user signing in */
  readonly email?: string
  /** Name of the application sending the email */
  readonly appName?: string
  /** Number of minutes until the magic link expires */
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
   * @remarks `MagicLinkEmailLocalization`
   */
  readonly localization?: Partial<MagicLinkEmailLocalization>
}

export const MagicLinkEmail = Html.component({
  name: "MagicLinkEmail",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: emailHead,
  view: (h) => {
    const copy = { ...localization, ...h.props.localization }
    const { appName, expirationMinutes = 5 } = h.props
    const title = appName
      ? copy.SIGN_IN_TO_APP_NAME.replaceAll("{appName}", () => appName)
      : copy.SIGN_IN_TO_YOUR_ACCOUNT
    return emailLayout(
      h,
      { ...h.props, expirationMinutes },
      {
        ...copy,
        preview: title,
        title,
        intro: copy.CLICK_BUTTON_TO_SIGN_IN,
        action: title,
        notice: copy.IF_YOU_DIDNT_REQUEST_THIS_EMAIL
      }
    )
  }
})

export const renderMagicLinkEmail = (props: MagicLinkEmailProps) =>
  HtmlServer.renderToHtml(MagicLinkEmail, props, {
    static: true,
    includeProps: false
  }).pipe(Effect.map((page) => emailDocument(page, props)))

export default MagicLinkEmail
