import type { AuthSettings } from "@better-auth-ui/effect-ui"
import type { Redacted } from "effect"
import { signupEmailOtpOffer } from "./components/auth/email-otp/signup-otp-offer"
import { readEmailOtpDocumentOptions } from "./email-otp-root"
import { verifyEmailContinuation } from "./components/auth/email-otp/verify-email-otp-continuation"
import { verifyOtpHref } from "./mount-email-otp-flows"

export { signupEmailOtpOffer } from "./components/auth/email-otp/signup-otp-offer"

export function signupOfferForRoot(
  settings: AuthSettings["Service"],
  element: HTMLElement
) {
  return signupEmailOtpOffer(settings, {
    requireEmailVerification:
      readEmailOtpDocumentOptions(element)?.requireEmailVerification === true
  })
}

export function openManualVerification({
  email
}: {
  email: Redacted.Redacted
}) {
  verifyEmailContinuation(verifyOtpHref).remember(email)
  window.location.assign(verifyOtpHref)
}
