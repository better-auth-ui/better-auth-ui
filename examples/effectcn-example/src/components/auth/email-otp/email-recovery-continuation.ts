import { Redacted } from "effect"

/** Router adapter: remember RequestAcknowledged.email, pass read() to the reset view, clear on PasswordReset. */
export function emailRecoveryContinuation(resetPathname: string) {
  const key = `better-auth-ui.email-otp-reset:${encodeURIComponent(resetPathname)}`
  return {
    remember(email: Redacted.Redacted) {
      try {
        sessionStorage.setItem(key, Redacted.value(email))
      } catch {
        /* Storage is optional. */
      }
    },
    read() {
      try {
        const value = sessionStorage.getItem(key)
        return value ? Redacted.make(value) : undefined
      } catch {
        return undefined
      }
    },
    clear() {
      try {
        sessionStorage.removeItem(key)
      } catch {
        /* Storage is optional. */
      }
    }
  }
}
