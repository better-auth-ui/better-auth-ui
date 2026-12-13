import { validateEmailAddress } from "@better-auth-ui/core"
import { Redacted } from "effect"

function normalize(value: string) {
  const address = value.trim().toLowerCase()
  return validateEmailAddress(address, {
    requiredMessage: "required",
    invalidMessage: "invalid"
  })
    ? undefined
    : address
}

/** Both the entry route and verification route must use the same configured pathname. */
export function verifyEmailContinuation(verifyPathname: string) {
  const key = `better-auth-ui.email-otp.verify:${encodeURIComponent(verifyPathname)}`
  return {
    remember(email: Redacted.Redacted) {
      try {
        const address = normalize(Redacted.value(email))
        if (address) sessionStorage.setItem(key, address)
        else sessionStorage.removeItem(key)
      } catch {
        /* Manual entry remains available. */
      }
    },
    read() {
      try {
        const stored = sessionStorage.getItem(key)
        if (stored !== null) {
          const address = normalize(stored)
          if (address) return Redacted.make(address)
          sessionStorage.removeItem(key)
        }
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
