import { validateEmailAddress } from "@better-auth-ui/core"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Redacted, Schema } from "effect"

export const privateText = Schema.Redacted(Schema.String)
export type RecoveryCopy = AuthSettings["Service"]["localization"]["auth"]
export const recoveryProps = {
  className: Schema.optional(Schema.String),
  signInHref: Schema.optional(Schema.String)
}
export function normalizedEmail(value: Redacted.Redacted) {
  return Redacted.make(Redacted.value(value).trim().toLowerCase())
}
export function emailIssue(email: Redacted.Redacted, copy: RecoveryCopy) {
  return validateEmailAddress(Redacted.value(email), {
    invalidMessage: copy.invalidEmail,
    requiredMessage: copy.fieldRequired
  })?.message
}
