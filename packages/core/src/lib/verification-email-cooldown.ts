type CooldownStorage = Pick<Storage, "getItem" | "setItem">

function sentAtKey(email: string) {
  return `better-auth-ui.verify-email.sent-at:${email.toLowerCase()}`
}

export function recordVerificationEmailSent(
  email: string,
  storage: CooldownStorage
): void {
  storage.setItem(sentAtKey(email), String(Date.now()))
}

export function remainingVerificationCooldown(
  email: string,
  storage: CooldownStorage,
  seconds: number
): number {
  const sentAt = Number(storage.getItem(sentAtKey(email)))
  if (!Number.isFinite(sentAt) || sentAt <= 0) return 0
  return Math.max(
    0,
    Math.min(seconds, seconds - Math.floor((Date.now() - sentAt) / 1000))
  )
}
