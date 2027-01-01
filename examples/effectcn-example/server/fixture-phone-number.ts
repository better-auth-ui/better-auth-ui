import { APIError } from "better-auth/api"
import { phoneNumber } from "better-auth/plugins"

import type { PhoneNumberDocumentOptions } from "../src/phone-number-root.ts"

type PhoneReceiver = (delivery: {
  phoneNumber: string
  code: string
}) => void | Promise<void>

export type FixturePhoneNumberOptions = PhoneNumberDocumentOptions & {
  readonly capture: PhoneReceiver
  readonly capturePasswordReset?: PhoneReceiver
  readonly signUpOnVerification?: boolean
  readonly disposableVerification?: boolean
}

export const seededPhoneNumber = "+12025550100"
export const disposablePhoneNumber = "+12025550101"
const send = "/phone-number/send-otp"
const verify = "/phone-number/verify"
const isReservedNumber = (value: string) => /^\+120255501\d{2}$/u.test(value)

const requestReset = "/phone-number/request-password-reset"
const reset = "/phone-number/reset-password"

export const isFixturePhonePath = (
  path: string,
  options?: FixturePhoneNumberOptions
) =>
  path === `/api/auth${send}` ||
  path === `/api/auth${verify}` ||
  (options?.changePhoneNumber === true && path === "/api/auth/update-user") ||
  (options?.passwordSignIn === true &&
    path === "/api/auth/sign-in/phone-number") ||
  (options?.passwordReset === true &&
    (path === `/api/auth${requestReset}` || path === `/api/auth${reset}`))

export function fixturePhoneNumber(
  options: FixturePhoneNumberOptions
): ReturnType<typeof phoneNumber> {
  return phoneNumber({
    phoneNumberValidator: isReservedNumber,
    requireVerification: options.passwordSignIn === true,
    sendOTP: options.capture,
    ...(options.passwordReset &&
      options.capturePasswordReset && {
        sendPasswordResetOTP: options.capturePasswordReset
      }),
    ...(options.signUpOnVerification === true && {
      signUpOnVerification: {
        getTempEmail: (number) => `${number.slice(1)}@phone.example.test`
      }
    })
  })
}

export function isPhoneRemoval(body: unknown) {
  return (
    typeof body === "object" &&
    body !== null &&
    "phoneNumber" in body &&
    body.phoneNumber === null &&
    Object.keys(body).length === 1
  )
}

export function isDisposablePhoneVerification(
  path: string,
  body: unknown,
  options: FixturePhoneNumberOptions
) {
  return (
    path === verify &&
    typeof body === "object" &&
    body !== null &&
    "updatePhoneNumber" in body &&
    body.updatePhoneNumber === true &&
    "phoneNumber" in body &&
    ((options.disposableVerification === true &&
      body.phoneNumber === disposablePhoneNumber) ||
      (options.changePhoneNumber === true &&
        typeof body.phoneNumber === "string" &&
        body.phoneNumber !== seededPhoneNumber &&
        isReservedNumber(body.phoneNumber))) &&
    Object.keys(body).every(
      (key) =>
        key === "phoneNumber" ||
        key === "code" ||
        key === "updatePhoneNumber" ||
        (options.changePhoneNumber === true &&
          key === "disableSession" &&
          "disableSession" in body &&
          body.disableSession === true)
    )
  )
}

export function guardFixturePhoneInput(path: string, body: unknown) {
  if (typeof body !== "object" || body === null) return

  if (path === "/sign-up/email" && "phoneNumber" in body) {
    throw new APIError("BAD_REQUEST", {
      message: "Verify the phone number first."
    })
  }
  if (
    (path === requestReset || path === reset) &&
    (!("phoneNumber" in body) ||
      typeof body.phoneNumber !== "string" ||
      !isReservedNumber(body.phoneNumber))
  ) {
    throw new APIError("BAD_REQUEST", {
      message: "Invalid fixture phone number."
    })
  }
  if (path !== verify) return

  // The provider validates numbers on send, but verify accepts arbitrary identifiers
  // and extra user fields, including an authenticated profile-update mode.
  if (
    !("phoneNumber" in body) ||
    typeof body.phoneNumber !== "string" ||
    !isReservedNumber(body.phoneNumber) ||
    Object.keys(body).some(
      (key) =>
        key !== "phoneNumber" && key !== "code" && key !== "disableSession"
    )
  ) {
    throw new APIError("BAD_REQUEST", {
      message: "Invalid phone verification request."
    })
  }
}
