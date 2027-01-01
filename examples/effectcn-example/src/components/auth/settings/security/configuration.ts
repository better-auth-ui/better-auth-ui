import { Schema } from "effect"
import { PasswordResetMethod } from "./commands"

const optionalText = Schema.optionalKey(Schema.String)
const optionalFlag = Schema.optionalKey(Schema.Boolean)

export const passwordOptions = {
  confirmPassword: optionalFlag,
  strengthMeter: optionalFlag,
  minPasswordLength: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
  ),
  maxPasswordLength: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
  ),
  passwordReset: Schema.optionalKey(PasswordResetMethod)
}

const className = { className: optionalText }
const reauthentication = { reauthenticateHref: optionalText }

export const providerOptions = {
  socialProviders: Schema.optionalKey(
    Schema.Array(Schema.Struct({ id: Schema.String, name: optionalText }))
  ),
  multipleAccountsPerProvider: optionalFlag,
  allowUnlinkingAllAccounts: optionalFlag
}

export const passwordProps = Schema.Struct({
  ...passwordOptions,
  ...className,
  ...reauthentication
})
export const linkedAccountsProps = Schema.Struct({
  ...providerOptions,
  ...className,
  ...reauthentication
})
export const sessionProps = Schema.Struct({
  signOutHref: optionalText,
  ...className,
  ...reauthentication
})

export const securityProps = Schema.Struct({
  ...sessionProps.fields,
  ...providerOptions,
  emailAndPassword: Schema.Struct({
    enabled: Schema.Boolean,
    ...passwordOptions
  }),
  accountHref: optionalText,
  securityHref: optionalText,
  organizationsHref: optionalText
})
