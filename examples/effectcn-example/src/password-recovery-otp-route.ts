export const passwordRecoveryOtpPath = "/auth/password-recovery-otp"
export const passwordRecoveryOtpMeta = {
  name: "fixture-password-recovery-otp",
  content: "enabled"
} as const

export function isCleanPage(url: URL, path: string) {
  // Comparing the serialized URL also rejects bare `?` and `#` delimiters.
  return url.href === `${url.origin}${path}`
}

export function hasPasswordRecoveryOtpMarker(head: HTMLHeadElement) {
  const { name, content } = passwordRecoveryOtpMeta
  const markers = head.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`)
  return markers.length === 1 && markers[0]?.content === content
}
