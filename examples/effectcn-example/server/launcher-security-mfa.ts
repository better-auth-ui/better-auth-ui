import { Clock, Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import {
  backupCodes,
  fixtureTwoFactorPath,
  isRecord,
  provisioningUri
} from "../src/components/auth/security-two-factor/contract.ts"

const pending = new Map<
  string,
  { session: string; setupId: string; expires: number }
>()

function json(
  body: object,
  { status = 200, cookies = [] }: { status?: number; cookies?: string[] } = {}
) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  })
  for (const cookie of cookies) {
    headers.append("Set-Cookie", cookie)
  }
  return Response.json(body, { headers, status })
}

function denied(status: number) {
  const codes = new Map([
    [400, "BAD_REQUEST"],
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [409, "WRONG_STATE"],
    [429, "RATE_LIMITED"]
  ])
  return json(
    { code: codes.get(status) ?? "UNAVAILABLE" },
    { status: codes.has(status) ? status : 503 }
  )
}

type Context = {
  readonly current: {
    user: { id: string; twoFactorEnabled?: boolean }
    session: { id: string; userId: string }
  } | null
  readonly send: (path: string, body: object) => Promise<Response>
}

export async function launcherTwoFactor(
  request: Request,
  { current, send }: Context
) {
  const { pathname, search } = new URL(request.url)
  const action = pathname.slice(fixtureTwoFactorPath.length + 1)
  if (!current || current.user.id !== current.session.userId) {
    return denied(401)
  }
  const enabled = current.user.twoFactorEnabled === true
  if (search) {
    return denied(404)
  }
  if (action === "status" && request.method === "GET") {
    return json({
      enabled,
      passwordRequired: true,
      deliveredCodeEnrollment: true
    })
  }
  if (
    request.method !== "POST" ||
    !["enable", "verify-totp", "disable", "generate-backup-codes"].includes(
      action
    )
  ) {
    return denied(404)
  }
  if (
    enabled !== (action === "disable" || action === "generate-backup-codes")
  ) {
    return denied(409)
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return denied(400)
  }
  const input: unknown = await request.json().catch(() => null)
  if (!isRecord(input)) {
    return denied(400)
  }
  const owner = current.user.id
  let body: object
  if (action === "verify-totp") {
    const setup = pending.get(owner)
    if (
      !setup ||
      setup.expires <= Effect.runSync(Clock.currentTimeMillis) ||
      setup.session !== current.session.id ||
      setup.setupId !== input["setupId"]
    ) {
      return denied(409)
    }
    const code = input["code"]
    if (typeof code !== "string" || !/^\d{6}$/u.test(code)) {
      return denied(400)
    }
    body = { code }
  } else {
    const password = input["password"]
    const method = input["method"] ?? "totp"
    if (
      typeof password !== "string" ||
      !password ||
      password.length > 1024 ||
      (method !== "otp" && method !== "totp")
    ) {
      return denied(400)
    }
    body = action === "enable" ? { password, method } : { password }
  }
  const response = await send(`two-factor/${action}`, body)
  const result: unknown = await response.json()
  if (!isRecord(result)) {
    return denied(503)
  }
  if (!response.ok) {
    return denied(result["code"] === "INVALID_CODE" ? 400 : response.status)
  }
  const cookies = response.headers.getSetCookie()
  if (action === "generate-backup-codes") {
    const codes = backupCodes(result["backupCodes"])
    return codes && result["status"] === true
      ? json({ backupCodes: codes }, { cookies })
      : denied(503)
  }
  pending.delete(owner)
  if (action === "enable" && result["method"] === "totp") {
    const codes = backupCodes(result["backupCodes"])
    const uri = provisioningUri(result["totpURI"])
    if (!codes || !uri) {
      return denied(503)
    }
    const setupId = Buffer.from(SecureRandom.randomBytesUnsafe(24)).toString(
      "base64url"
    )
    const now = Effect.runSync(Clock.currentTimeMillis)
    for (const [id, entry] of pending) {
      if (entry.expires <= now) {
        pending.delete(id)
      }
    }
    pending.set(owner, {
      session: current.session.id,
      setupId,
      expires: now + 300_000
    })
    return json({ setupId, backupCodes: codes, totpURI: uri.href }, { cookies })
  }
  if (
    cookies.length === 0 ||
    (action === "verify-totp" &&
      (!isRecord(result["user"]) || result["user"]["id"] !== owner)) ||
    (action === "disable" && result["status"] !== true) ||
    (action === "enable" && result["method"] !== "otp")
  ) {
    return denied(503)
  }
  return json({ enabled: action !== "disable" }, { cookies })
}
