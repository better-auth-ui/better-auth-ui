export const fixtureTwoFactorPath = "/api/auth/security-settings/two-factor"

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function backupCodes(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length !== 10) return undefined
  const codes = value.filter(
    (entry): entry is string =>
      typeof entry === "string" && /^[a-z0-9]{5}-[a-z0-9]{5}$/iu.test(entry)
  )
  return codes.length === value.length ? codes : undefined
}

export function provisioningUri(value: unknown): URL | undefined {
  if (typeof value !== "string" || value.length > 1024) return undefined
  const uri = URL.parse(value)
  if (uri?.protocol !== "otpauth:" || uri.hostname !== "totp") return undefined
  return /^[A-Z2-7]+$/u.test(uri.searchParams.get("secret") ?? "")
    ? uri
    : undefined
}
