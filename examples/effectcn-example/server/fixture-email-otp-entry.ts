import { resolveEmailOtpDocumentOptions } from "../src/email-otp-root.ts"

export const emailOtpLoginPath = "/sign-in/email-otp"

export type FixtureEmailOtpEntry = {
  readonly otpLength?: number
  readonly path?: string
  readonly signIn?: boolean
  readonly emailAndPasswordEnabled?: boolean
  readonly passwordReset?: boolean
  readonly disableSignUp?: boolean
  readonly requireEmailVerification?: boolean
  readonly overrideDefaultEmailVerification?: boolean
  readonly sendVerificationOnSignUp?: boolean
  readonly receive: (delivery: {
    email: string
    type: "sign-in" | "email-verification"
    otp: string
  }) => void | Promise<void>
}

export function fixtureEmailOtpDocument(
  entry: FixtureEmailOtpEntry,
  capabilities: {
    emailAndPasswordEnabled: boolean
    requireEmailVerification: boolean
    passwordReset: boolean
    changeEmail: boolean
    verifyCurrentEmail: boolean
  }
) {
  const otpLength = entry.otpLength ?? 6
  if (!Number.isSafeInteger(otpLength) || otpLength < 1 || otpLength > 16)
    throw new Error("Invalid email OTP length")
  const { requireEmailVerification, ...uiCapabilities } = capabilities
  return {
    ...resolveEmailOtpDocumentOptions({
      ...(entry.path !== undefined && { path: entry.path }),
      signIn: entry.signIn !== false,
      disableSignUp: entry.disableSignUp !== false,
      otpLength,
      emailVerification: entry.overrideDefaultEmailVerification === true,
      ...uiCapabilities
    }),
    ...(requireEmailVerification && { requireEmailVerification: true })
  }
}

export function disposableEntryEmail(email: unknown): email is string {
  return typeof email === "string" && /^[^@\s]+@example\.test$/iu.test(email)
}
