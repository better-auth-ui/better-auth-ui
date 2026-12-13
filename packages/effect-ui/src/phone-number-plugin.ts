import {
  phoneNumberPlugin,
  phoneNumberLocalization,
  getPhoneNumberCountries,
  type PhoneNumberAdapter
} from "@better-auth-ui/core/plugins/phone-number"
import { Array, Option, Record, Schema } from "effect"
import type { AuthSettings } from "./auth-layer"

export {
  phoneNumberPlugin,
  type PhoneNumberPluginOptions
} from "@better-auth-ui/core/plugins/phone-number"

const Country = Schema.suspend(() =>
  Schema.Literals(Array.map(getPhoneNumberCountries("en"), ({ code }) => code))
)

const Adapter = Schema.declare(
  (value): value is PhoneNumberAdapter =>
    typeof value === "object" &&
    value !== null &&
    "format" in value &&
    typeof value.format === "function" &&
    "getCountry" in value &&
    typeof value.getCountry === "function" &&
    "normalize" in value &&
    typeof value.normalize === "function"
)

const Resolved = Schema.Struct({
  adapter: Adapter,
  countries: Schema.UndefinedOr(Schema.Array(Country)),
  defaultCountry: Country,
  locale: Schema.String,
  localization: Schema.Struct(
    Record.map(phoneNumberLocalization, () => Schema.String)
  ),
  otpLength: Schema.Number,
  signIn: Schema.Boolean,
  passwordSignIn: Schema.Boolean,
  passwordReset: Schema.Boolean,
  changePhoneNumber: Schema.Boolean,
  viewPaths: Schema.Struct({
    auth: Schema.Struct({
      phoneNumber: Schema.String,
      phoneNumberForgotPassword: Schema.String,
      phoneNumberResetPassword: Schema.String
    })
  })
})

function withEnabledViewPaths(options: typeof Resolved.Type) {
  const paths = options.viewPaths.auth
  return {
    ...options,
    enabledViewPaths: {
      ...((options.signIn || options.passwordSignIn) && {
        phoneNumber: paths.phoneNumber
      }),
      ...(options.passwordReset && {
        phoneNumberForgotPassword: paths.phoneNumberForgotPassword,
        phoneNumberResetPassword: paths.phoneNumberResetPassword
      })
    }
  }
}

export type PhoneNumberOptions = ReturnType<typeof withEnabledViewPaths>

export function readPhoneNumberOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<PhoneNumberOptions> {
  return Array.findFirst(
    settings.plugins,
    ({ id }) => id === phoneNumberPlugin.id
  ).pipe(
    Option.map(Schema.decodeUnknownSync(Resolved)),
    Option.map(withEnabledViewPaths)
  )
}
