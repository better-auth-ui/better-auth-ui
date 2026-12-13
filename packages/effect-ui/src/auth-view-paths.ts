// The installed Organization route config mirrors these example view segments
// without requiring the private SDK package.
export const baseAuthViewPaths = {
  signIn: "sign-in",
  signUp: "sign-up",
  signOut: "sign-out",
  redirect: "redirect",
  verifyEmail: "verify-email",
  verifyEmailLink: "verify-email-link",
  passwordRecoveryOtp: "password-recovery-otp",
  twoFactor: "two-factor"
} as const

export type OrganizationAuthViewPaths = { readonly acceptInvitation: string }

export function resolveAcceptInvitationSegment(
  segment = "accept-invitation"
): string {
  if (
    segment.length > 64 ||
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.exec(segment)?.[0] !== segment ||
    Object.values<string>(baseAuthViewPaths).includes(segment)
  ) {
    throw new Error("Invalid organization view paths")
  }
  return segment
}
