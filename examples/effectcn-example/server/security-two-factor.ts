import type { betterAuth } from "better-auth"
import {
  twoFactor,
  type TwoFactorOptions
} from "better-auth/plugins/two-factor"
import { Clock, Effect } from "effect"
import { SecureRandom } from "effect/crypto"
import { DatabaseSync } from "node:sqlite"
import {
  backupCodes,
  fixtureTwoFactorPath,
  isRecord,
  provisioningUri
} from "../src/components/auth/security-two-factor/contract.ts"

export { fixtureTwoFactorPath }

const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d*$/u
const challengeTotp = "/api/auth/two-factor/verify-totp"
const challengeBackup = "/api/auth/two-factor/verify-backup-code"
const challengeSendOtp = "/api/auth/two-factor/send-otp"
const challengeVerifyOtp = "/api/auth/two-factor/verify-otp"
const providerRoutes = {
  enable: "enable",
  "verify-totp": "verify-totp",
  disable: "disable",
  "generate-backup-codes": "generate-backup-codes"
} as const

type Route = keyof typeof providerRoutes
type BetterAuth = ReturnType<typeof betterAuth>
type Auth = {
  readonly api: Pick<BetterAuth["api"], "getSession" | "listUserAccounts">
  readonly handler: BetterAuth["handler"]
  readonly $context: Promise<
    Pick<Awaited<BetterAuth["$context"]>, "options" | "authCookies">
  >
}
type Handle = (
  request: Request,
  input: {
    readonly target: string | undefined
    readonly requestOrigin: string
    readonly auth: Auth
  }
) => Promise<Response>
type PrivateReceiver = NonNullable<
  NonNullable<TwoFactorOptions["otpOptions"]>["sendOTP"]
>

export type FixtureTwoFactorOptions = {
  readonly allowPasswordless?: boolean
  readonly receiveSignInOtp?: (delivery: {
    email: string
    code: string
  }) => Promise<void>
}

type FixtureOptions = FixtureTwoFactorOptions & {
  readonly origin: string
  readonly isDisposableOwner: (id: string) => boolean
}

function json(body: object, status = 200, cookies: readonly string[] = []) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff"
  })
  for (const cookie of cookies) headers.append("Set-Cookie", cookie)
  return Response.json(body, { status, headers })
}

function denied(status: number) {
  switch (status) {
    case 400: {
      return json({ code: "BAD_REQUEST" }, 400)
    }
    case 401: {
      return json({ code: "UNAUTHORIZED" }, 401)
    }
    case 403: {
      return json({ code: "FORBIDDEN" }, 403)
    }
    case 404: {
      return json({ code: "NOT_FOUND" }, 404)
    }
    case 409: {
      return json({ code: "WRONG_STATE" }, 409)
    }
    case 429: {
      return json({ code: "RATE_LIMITED" }, 429)
    }
    default: {
      return json({ code: "UNAVAILABLE" }, 503)
    }
  }
}

function isRoute(path: string): path is Route {
  return Object.hasOwn(providerRoutes, path)
}

async function readBody(
  request: Request
): Promise<Record<string, unknown> | undefined> {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json" || !request.body) return undefined
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const reader = request.body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(8192)
  let length = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) break
      if (part.value.length > bytes.length - length) return undefined
      bytes.set(part.value, length)
      length += part.value.length
    }
    const body: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, length)
      )
    )
    return isRecord(body) ? body : undefined
  } catch {
    return undefined
  } finally {
    signal.removeEventListener("abort", cancel)
    cancel()
    reader.releaseLock()
    bytes.fill(0)
  }
}

function privateSender(
  isDisposableOwner: FixtureOptions["isDisposableOwner"],
  receive: NonNullable<FixtureOptions["receiveSignInOtp"]>
): PrivateReceiver {
  return ({ user, otp }, ctx) => {
    if (
      ctx?.path !== "/two-factor/send-otp" ||
      ctx.context.session ||
      !isDisposableOwner(user.id)
    ) {
      throw new Error("Private fixture receiver unavailable.")
    }
    return Promise.resolve()
      .then(() => receive({ email: user.email, code: otp }))
      .catch(() => {
        throw new Error("Private fixture receiver unavailable.")
      })
  }
}

/** Mount the handler and plugin together only after the separate sign-in continuation is ready. */
export function createFixtureTwoFactor({
  origin,
  isDisposableOwner,
  allowPasswordless = false,
  receiveSignInOtp
}: FixtureOptions): {
  readonly plugin: ReturnType<typeof twoFactor>
  /** POST only, forwarded by the separate pre-session sign-in challenge adapter. */
  readonly challengePaths: readonly string[]
  readonly handle: Handle
} {
  if (!loopback.test(origin))
    throw new Error("Two-factor settings require the local Security fixture.")
  const plugin = twoFactor({
    issuer: "EffectCN Example",
    allowPasswordless,
    skipVerificationOnEnable: false,
    backupCodeOptions: { storeBackupCodes: "encrypted" },
    ...(receiveSignInOtp && {
      otpOptions: {
        storeOTP: "hashed",
        sendOTP: privateSender(isDisposableOwner, receiveSignInOtp)
      }
    })
  })
  // Pair verification with the exact start request and authenticated session.
  // Better Auth alone generates, stores and verifies the actual secrets.
  const pending = new Map<
    string,
    { id: string; session: string; expires: number }
  >()
  let writing = false

  const handle: Handle = async (request, { target, requestOrigin, auth }) => {
    const url = new URL(request.url)
    const action = url.pathname.slice(fixtureTwoFactorPath.length + 1)
    const read = action === "status" && request.method === "GET"
    if (
      target !== `${fixtureTwoFactorPath}/${action}` ||
      url.pathname !== target ||
      url.search ||
      url.hash ||
      (!read && (request.method !== "POST" || !isRoute(action)))
    )
      return denied(404)
    const source = request.headers.get("Origin")
    const site = request.headers.get("Sec-Fetch-Site")
    if (
      !loopback.test(requestOrigin) ||
      url.href !== `${requestOrigin}${target}` ||
      (source !== null && source !== origin) ||
      (!read && source !== origin) ||
      site === "cross-site" ||
      site === "same-site"
    )
      return denied(403)
    const cookie = request.headers.get("Cookie")
    if (!cookie) return denied(401)
    const input = read ? undefined : await readBody(request)
    if (!read && !input) return denied(400)
    if (!read) {
      if (writing || request.signal.aborted) return denied(409)
      writing = true
    }
    try {
      const context = await auth.$context
      const database: unknown = context.options.database
      if (
        !(database instanceof DatabaseSync) ||
        database.location() !== null ||
        !context.options.plugins?.some((configured) => configured === plugin)
      )
        return denied(503)
      const current = await auth.api.getSession({
        headers: new Headers({ Cookie: cookie }),
        query: { disableCookieCache: true, disableRefresh: true }
      })
      if (!current || current.session.userId !== current.user.id)
        return denied(401)
      const owner = current.user.id
      if (!isDisposableOwner(owner)) return denied(403)
      const enabled =
        "twoFactorEnabled" in current.user &&
        current.user.twoFactorEnabled === true
      let passwordRequired = true
      if (allowPasswordless && action !== "verify-totp") {
        const accounts = await auth.api.listUserAccounts({
          headers: new Headers({ Cookie: cookie })
        })
        if (
          !accounts.every(
            (account) =>
              account.userId === owner && typeof account.providerId === "string"
          )
        )
          return denied(503)
        passwordRequired = accounts.some(
          (account) => account.providerId === "credential"
        )
      }
      if (read)
        return json({
          enabled,
          ...(allowPasswordless && { passwordRequired }),
          ...(receiveSignInOtp && { deliveredCodeEnrollment: true })
        })
      if (!isRoute(action) || !input) return denied(404)
      if (
        enabled !== (action === "disable" || action === "generate-backup-codes")
      )
        return denied(409)

      let body: object
      let providerCookie = cookie
      if (action === "verify-totp") {
        if (
          Object.keys(input).length !== 2 ||
          typeof input["setupId"] !== "string" ||
          typeof input["code"] !== "string" ||
          !/^\d{6}$/u.test(input["code"])
        )
          return denied(400)
        const setup = pending.get(owner)
        if (
          !setup ||
          setup.expires <= Effect.runSync(Clock.currentTimeMillis) ||
          setup.session !== current.session.id ||
          setup.id !== input["setupId"]
        )
          return denied(409)
        // Do not let the dual-purpose provider endpoint fall back to signing in.
        const { sessionToken, dontRememberToken } = context.authCookies
        providerCookie = cookie
          .split(";")
          .filter((part) => {
            const name = part.split("=", 1)[0]?.trim()
            return name === sessionToken.name || name === dontRememberToken.name
          })
          .join(";")
        body = { code: input["code"] }
      } else {
        const password = input["password"]
        if (
          Object.keys(input).some(
            (key) =>
              key !== "password" && !(action === "enable" && key === "method")
          ) ||
          ((passwordRequired || password !== undefined) &&
            (typeof password !== "string" ||
              !password ||
              password.length > 1024))
        )
          return denied(400)
        const method = input["method"] === undefined ? "totp" : input["method"]
        if (method !== "totp" && !(method === "otp" && receiveSignInOtp))
          return denied(400)
        body = action === "enable" ? { password, method } : { password }
      }

      const response = await auth.handler(
        new Request(`${origin}/api/auth/two-factor/${providerRoutes[action]}`, {
          method: "POST",
          headers: {
            Cookie: providerCookie,
            Origin: origin,
            "Content-Type": "application/json"
          },
          signal: request.signal,
          body: JSON.stringify(body)
        })
      )
      if (!response.ok) {
        if (response.status === 401 && action === "verify-totp") {
          const error: unknown = await response.json()
          if (isRecord(error) && error["code"] === "INVALID_CODE")
            return denied(400)
        } else {
          await response.body?.cancel()
        }
        return denied(response.status)
      }
      const result: unknown = await response.json()
      if (!isRecord(result)) return denied(503)
      const cookies = response.headers.getSetCookie()
      switch (action) {
        case "enable": {
          pending.delete(owner)
          if (input["method"] === "otp") {
            const sessionCookie = cookies
              .find((value) =>
                value.startsWith(`${context.authCookies.sessionToken.name}=`)
              )
              ?.split(";", 1)[0]
            if (result["method"] !== "otp" || !sessionCookie) return denied(503)
            const activated = await auth.api.getSession({
              headers: new Headers({ Cookie: sessionCookie }),
              query: { disableCookieCache: true, disableRefresh: true }
            })
            if (
              activated?.session.userId !== owner ||
              activated.user.id !== owner ||
              !("twoFactorEnabled" in activated.user) ||
              activated.user.twoFactorEnabled !== true
            )
              return denied(503)
            return json({ enabled: true }, 200, cookies)
          }
          const codes = backupCodes(result["backupCodes"])
          const uri = provisioningUri(result["totpURI"])
          if (
            !codes ||
            !uri ||
            result["method"] !== "totp" ||
            cookies.length > 0
          )
            return denied(503)
          const id = Buffer.from(SecureRandom.randomBytesUnsafe(24)).toString(
            "base64url"
          )
          pending.set(owner, {
            id,
            session: current.session.id,
            expires: Effect.runSync(Clock.currentTimeMillis) + 300_000
          })
          return json({ setupId: id, totpURI: uri.href, backupCodes: codes })
        }
        case "verify-totp": {
          pending.delete(owner)
          if (
            !isRecord(result["user"]) ||
            result["user"]["id"] !== owner ||
            cookies.length === 0
          )
            return denied(503)
          return json({ enabled: true }, 200, cookies)
        }
        case "generate-backup-codes": {
          const codes = backupCodes(result["backupCodes"])
          if (!codes || result["status"] !== true || cookies.length > 0)
            return denied(503)
          return json({ backupCodes: codes })
        }
        case "disable": {
          if (result["status"] !== true || cookies.length === 0)
            return denied(503)
          return json({ enabled: false }, 200, cookies)
        }
      }
      return denied(503)
    } catch {
      return denied(503)
    } finally {
      if (!read) writing = false
    }
  }

  const challengePaths = Object.freeze([
    challengeTotp,
    challengeBackup,
    ...(receiveSignInOtp ? [challengeSendOtp, challengeVerifyOtp] : [])
  ])
  return { plugin, challengePaths, handle }
}
