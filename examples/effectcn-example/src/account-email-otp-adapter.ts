import {
  accountSettingsApiPath,
  emailOtpChangeAddressLayer,
  type EmailOtpChangeAddressClient
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Schema } from "effect"

const confirmed = Schema.is(Schema.Struct({ confirmed: Schema.Literal(true) }))

// The account facade deliberately returns the same acknowledgement for an occupied destination.
const adapt =
  (
    action: "request" | "confirm"
  ): EmailOtpChangeAddressClient["emailOtp"]["changeEmail"] =>
  async ({ newEmail, otp, fetchOptions }) => {
    const response = await fetch(`${accountSettingsApiPath}/email/${action}`, {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: fetchOptions.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newEmail, otp })
    })
    if (
      response.status !== 200 ||
      response.redirected ||
      !confirmed(await response.json())
    )
      return { data: null, error: true }
    return { data: { success: true }, error: null }
  }

export function accountEmailOtpProviderLayer() {
  const client = createAuthClient({ plugins: [emailOTPClient()] })
  return emailOtpChangeAddressLayer({
    getSession: (input) => client.getSession(input),
    emailOtp: {
      sendVerificationOtp: (input) =>
        client.emailOtp.sendVerificationOtp(input),
      requestEmailChange: adapt("request"),
      changeEmail: adapt("confirm")
    }
  })
}
