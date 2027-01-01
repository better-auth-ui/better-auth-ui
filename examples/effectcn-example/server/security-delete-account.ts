import type { BetterAuthOptions, betterAuth } from "better-auth"
import { APIError } from "better-auth/api"
import { AsyncLocalStorage } from "node:async_hooks"
import type { DatabaseSync } from "node:sqlite"
import { deleteAccountPath } from "../src/components/auth/security-delete-account/contract.ts"
import { createFixtureDeleteCleanup } from "./security-delete-cleanup.ts"
import { personalApiKeyPlugin } from "./security-personal-keys.ts"

export { deleteAccountPath }
export const deleteAccountDisabledPaths = [
  "/delete-user",
  "/delete-user/callback"
] as const

type Auth = Pick<
  ReturnType<typeof betterAuth>["api"],
  "getSession" | "listUserAccounts" | "deleteUser" | "deleteUserCallback"
>

type Dispatch = {
  readonly target: string | undefined
  readonly auth: {
    readonly api: Auth
    readonly $context: Promise<{ readonly options: BetterAuthOptions }>
  }
}

export type FixtureDeleteAccount = {
  readonly deleteUser: NonNullable<
    NonNullable<BetterAuthOptions["user"]>["deleteUser"]
  >
  readonly personalApiKeys: ReturnType<typeof personalApiKeyPlugin>
  readonly installCleanup: () => void
  /** In-process test receiver only; never dispatch a public callback route. */
  readonly confirmVerification: (
    request: Request,
    dispatch: Dispatch,
    link: string
  ) => Promise<Response>
  readonly handle: (request: Request, dispatch: Dispatch) => Promise<Response>
}

export type FixtureDeleteAccountOptions = {
  /** Trusted browser-facing auth origin, never derived from request headers. */
  readonly origin: string
  /** Trusted listener origin for a dev proxy. Omit when the request URL is normalized. */
  readonly requestOrigin?: string
  readonly database: DatabaseSync
  readonly receiveVerification?: (url: string) => void
  /** Grant only to the synthetic owners explicitly created in this disposable SQLite fixture. */
  readonly isDisposableOwner: (ownerId: string) => boolean
}

function json(body: object, status = 200, cookies: readonly string[] = []) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  })
  for (const cookie of cookies) headers.append("Set-Cookie", cookie)
  return Response.json(body, { status, headers })
}

function denied(status: number, reason?: "reauthentication-required") {
  return json({ confirmed: false, ...(reason && { reason }) }, status)
}

async function readBody(
  request: Request
): Promise<{ password?: string } | undefined> {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json" || !request.body) return undefined
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const reader = request.body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  deadline.addEventListener("abort", cancel, { once: true })
  // Bound input and redact all parsing failures at the boundary.
  const bytes = new Uint8Array(8192)
  let length = 0
  try {
    for (;;) {
      deadline.throwIfAborted()
      const part = await reader.read()
      deadline.throwIfAborted()
      if (part.done) break
      if (part.value.byteLength > bytes.length - length) return undefined
      bytes.set(part.value, length)
      length += part.value.byteLength
    }
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, length)
      )
    )
    if (!value || typeof value !== "object" || Array.isArray(value))
      return undefined
    const keys = Object.keys(value)
    if (keys.length === 0) return {}
    if (
      keys.length !== 1 ||
      !("password" in value) ||
      typeof value.password !== "string" ||
      value.password.length === 0 ||
      value.password.length > 1024
    )
      return undefined
    return { password: value.password }
  } catch {
    return undefined
  } finally {
    deadline.removeEventListener("abort", cancel)
    cancel()
    reader.releaseLock()
    bytes.fill(0)
  }
}

async function credentialStatus(auth: Auth, headers: Headers, ownerId: string) {
  const accounts = await auth.listUserAccounts({ headers })
  if (accounts.some((account) => account.userId !== ownerId)) {
    throw new APIError("SERVICE_UNAVAILABLE")
  }
  return accounts.some((account) => account.providerId === "credential")
}

/** Install the returned option and handler together, only on the disposable fixture. */
export function createFixtureDeleteAccount({
  origin,
  requestOrigin = origin,
  database,
  receiveVerification,
  isDisposableOwner
}: FixtureDeleteAccountOptions): FixtureDeleteAccount {
  const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u
  const trustedOrigins = loopback.test(origin) && loopback.test(requestOrigin)
  const cleanup = createFixtureDeleteCleanup(database)
  const personalApiKeys = personalApiKeyPlugin()
  const active = new AsyncLocalStorage<{
    readonly ownerId: string
    readonly checkCredentialStatus: () => Promise<boolean>
    readonly needsPassword: boolean
    authorized: boolean
    sent: boolean
  }>()
  const inProgress = new Set<string>()
  const pending = new Map<string, string>()
  const sendDeleteAccountVerification = receiveVerification
    ? ({ user, url }: { user: { id: string }; url: string }) => {
        const attempt = active.getStore()
        if (
          !attempt ||
          attempt.ownerId !== user.id ||
          !isDisposableOwner(user.id) ||
          !url.startsWith(`${origin}/api/auth/delete-user/callback?token=`)
        )
          throw new APIError("FORBIDDEN")
        receiveVerification(url)
        pending.set(user.id, url)
        attempt.sent = true
        return Promise.resolve()
      }
    : undefined
  const deleteUser = {
    ...(sendDeleteAccountVerification && { sendDeleteAccountVerification }),
    enabled: true,
    beforeDelete: async (user: { readonly id: string }) => {
      const attempt = active.getStore()
      if (!attempt || attempt.ownerId !== user.id)
        throw new APIError("FORBIDDEN")
      try {
        if (!isDisposableOwner(user.id)) throw new APIError("FORBIDDEN")
        // Better Auth runs this hook *after* verifying the password, freshness or confirmation token.
        if ((await attempt.checkCredentialStatus()) !== attempt.needsPassword) {
          throw new APIError("BAD_REQUEST")
        }
        if (!cleanup.ready()) throw new APIError("SERVICE_UNAVAILABLE")
        attempt.authorized = true
      } catch (cause) {
        if (
          cause instanceof APIError &&
          (cause.statusCode === 400 || cause.statusCode === 403)
        ) {
          throw new APIError(
            cause.statusCode === 400 ? "BAD_REQUEST" : "FORBIDDEN"
          )
        }
        throw new APIError("SERVICE_UNAVAILABLE")
      }
    }
  }
  async function dispatch(
    request: Request,
    { target, auth }: Dispatch,
    link?: string
  ) {
    const isRead = request.method === "GET"
    if (
      !trustedOrigins ||
      target !== deleteAccountPath ||
      (!isRead && request.method !== "POST")
    ) {
      return denied(404)
    }
    const url = new URL(request.url)
    if (`${url.pathname}${url.search}${url.hash}` !== deleteAccountPath)
      return denied(404)
    const source = request.headers.get("Origin")
    const site = request.headers.get("Sec-Fetch-Site")
    if (
      url.href !== `${requestOrigin}${deleteAccountPath}` ||
      (source !== null && source !== origin) ||
      (!isRead && source !== origin) ||
      site === "cross-site" ||
      site === "same-site"
    ) {
      return denied(403)
    }
    const cookie = request.headers.get("Cookie")
    if (!cookie) return denied(401)
    const headers = new Headers({ Cookie: cookie })
    try {
      const { options } = await auth.$context
      const keyPlugins = options.plugins?.filter(
        (plugin) => plugin.id === personalApiKeys.id
      )
      if (
        options.database !== database ||
        keyPlugins?.length !== 1 ||
        keyPlugins[0] !== personalApiKeys ||
        options.secondaryStorage ||
        (options.user?.modelName ?? "user") !== "user" ||
        options.user?.deleteUser?.beforeDelete !== deleteUser.beforeDelete ||
        options.user.deleteUser.sendDeleteAccountVerification !==
          sendDeleteAccountVerification ||
        options.user.deleteUser.afterDelete ||
        !options.user.deleteUser.enabled ||
        !cleanup.ready()
      ) {
        return denied(503)
      }
      const current = await auth.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true }
      })
      if (!current || current.user.id !== current.session.userId)
        return denied(401)
      const ownerId = current.user.id
      if (!isDisposableOwner(ownerId)) return denied(403)
      const checkCredentialStatus = () =>
        credentialStatus(auth.api, headers, ownerId)
      const credential = await checkCredentialStatus()
      const needsPassword = !receiveVerification && credential
      if (isRead)
        return json({
          needsPassword,
          ...(receiveVerification && { verification: true })
        })
      if (
        link !== undefined &&
        (!receiveVerification || pending.get(ownerId) !== link)
      )
        return denied(400)
      const input = await readBody(request)
      if (!input || needsPassword !== (input.password !== undefined))
        return denied(400)
      if (request.signal.aborted || inProgress.has(ownerId)) return denied(409)
      inProgress.add(ownerId)
      const attempt = {
        ownerId,
        checkCredentialStatus,
        needsPassword: credential,
        sent: false,
        authorized: false
      }
      try {
        const token = link && new URL(link).searchParams.get("token")
        if (link && !token) return denied(400)
        if (token) pending.delete(ownerId)
        const { response, headers: resultHeaders } = await active.run(
          attempt,
          () =>
            token
              ? auth.api.deleteUserCallback({
                  headers,
                  query: { token },
                  returnHeaders: true
                })
              : auth.api.deleteUser({
                  headers,
                  body: input,
                  returnHeaders: true
                })
        )
        if (receiveVerification && !token) {
          return attempt.sent &&
            response.success &&
            response.message === "Verification email sent"
            ? json({ confirmed: false, verificationSent: true })
            : denied(503)
        }
        if (
          !attempt.authorized ||
          !response.success ||
          response.message !== "User deleted" ||
          !cleanup.ownerRemoved(ownerId)
        )
          return denied(503)
        return json({ confirmed: true }, 200, resultHeaders.getSetCookie())
      } finally {
        inProgress.delete(ownerId)
      }
    } catch (cause) {
      if (cause instanceof APIError) {
        if (
          cause.statusCode === 400 &&
          cause.body?.code === "SESSION_EXPIRED"
        ) {
          return denied(403, "reauthentication-required")
        }
        if (
          cause.statusCode === 400 ||
          cause.statusCode === 401 ||
          cause.statusCode === 403
        )
          return denied(cause.statusCode)
      }
      return denied(503)
    }
  }
  return {
    deleteUser,
    handle: (request, context) => dispatch(request, context),
    confirmVerification: (request, context, link) =>
      dispatch(request, context, link),
    personalApiKeys,
    installCleanup: cleanup.install
  }
}
