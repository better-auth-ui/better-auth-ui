import { getPhoneNumberCountries } from "@better-auth-ui/core/plugins/phone-number"
import { Array, Redacted, Schema } from "effect"

const country = Schema.suspend(() =>
  Schema.Literals(Array.map(getPhoneNumberCountries("en"), ({ code }) => code))
)
export const PrivatePhoneDraft = Schema.Redacted(
  Schema.Struct({
    country,
    display: Schema.String,
    e164: Schema.optional(Schema.String),
    isValid: Schema.Boolean
  })
)
export const privateText = Schema.Redacted(Schema.String)

export function isNormalizedNumber(number: string) {
  return /^\+[1-9]\d{1,14}$/u.test(number)
}

/** Bind both routes to the same configured reset pathname. Storage is optional. */
export function phonePasswordContinuation(resetPathname: string) {
  const key = `better-auth-ui.phone-number-reset:${encodeURIComponent(resetPathname)}`
  return {
    remember(phoneNumber: Redacted.Redacted) {
      try {
        const number = Redacted.value(phoneNumber)
        if (isNormalizedNumber(number)) sessionStorage.setItem(key, number)
        else sessionStorage.removeItem(key)
      } catch {
        /* Manual entry remains available. */
      }
    },
    read() {
      try {
        const number = sessionStorage.getItem(key)
        if (number && isNormalizedNumber(number)) return Redacted.make(number)
        if (number !== null) sessionStorage.removeItem(key)
      } catch {
        /* Manual entry remains available. */
      }
      return undefined
    },
    clear() {
      try {
        sessionStorage.removeItem(key)
      } catch {
        /* Storage may be disabled. */
      }
    }
  }
}
