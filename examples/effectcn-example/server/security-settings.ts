import type { betterAuth } from "better-auth"
import { APIError } from "better-auth/api"
import { Array, Match, Option, Schema } from "effect"
import { AsyncLocalStorage } from "node:async_hooks"
import { disposableEntryEmail } from "./fixture-email-otp-entry.ts"
import {
  handleFixtureRecovery,
  type SetupOwner
} from "./fixture-password-recovery.ts"
import {
  handleFixturePasswordRecoveryLinkRequest,
  linkRecoveryRequestPath,
  linkRecoveryResetPath
} from "./fixture-password-recovery-link-request.ts"

export const securitySettingsPath = "/api/auth/security-settings"
export const securityPagePath = "/settings/security"

const recordId = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/u))
const mutation = Schema.Union([
  Schema.TaggedStruct("Password", {
    currentPassword: Schema.String.check(Schema.isMaxLength(1024)),
    newPassword: Schema.String.check(Schema.isMaxLength(1024))
  }),
  Schema.TaggedStruct("FirstPassword", {
    otp: Schema.String.check(Schema.isPattern(/^\d{1,16}$/u)),
    newPassword: Schema.String.check(Schema.isMaxLength(1024))
  }),
  Schema.TaggedStruct("Revoke", { sessionId: recordId }),
  Schema.TaggedStruct("RevokeOthers", {}),
  Schema.TaggedStruct("RevokeAll", {}),
  Schema.TaggedStruct("Recovery", { method: Schema.Literals(["otp", "link"]) }),
  Schema.TaggedStruct("Link", { providerId: recordId }),
  Schema.TaggedStruct("Unlink", { accountId: recordId })
])
type Mutation = typeof mutation.Type
const mutationTags = new Map<string, Mutation["_tag"]>([
  [`${securitySettingsPath}/password`, "Password"],
  [`${securitySettingsPath}/password/setup`, "FirstPassword"],
  [`${securitySettingsPath}/sessions/revoke`, "Revoke"],
  [`${securitySettingsPath}/sessions/revoke-others`, "RevokeOthers"],
  [`${securitySettingsPath}/sessions/revoke-all`, "RevokeAll"],
  [`${securitySettingsPath}/password/recovery`, "Recovery"],
  [`${securitySettingsPath}/accounts/link`, "Link"],
  [`${securitySettingsPath}/accounts/unlink`, "Unlink"]
])
const decodeMutation = Schema.decodeUnknownOption(mutation)

type SecurityProvider = Pick<
  ReturnType<typeof betterAuth>["api"],
  | "listSessions"
  | "listUserAccounts"
  | "changePassword"
  | "revokeSession"
  | "revokeOtherSessions"
  | "revokeSessions"
  | "getSession"
  | "unlinkAccount"
>
type ReadSession = (
  headers: Headers
) => ReturnType<ReturnType<typeof betterAuth>["api"]["getSession"]>

function json(
  body: object,
  {
    status = 200,
    cookies = []
  }: {
    readonly status?: number
    readonly cookies?: readonly string[]
  } = {}
) {
  const headers = new Headers({ "Cache-Control": "no-store" })
  for (const cookie of cookies) {
    headers.append("Set-Cookie", cookie)
  }
  return Response.json(body, { status, headers })
}

function denied(
  status: number,
  reason?: "reauthentication-required" | "compromised" | "unavailable"
) {
  return json({ confirmed: false, ...(reason && { reason }) }, { status })
}

function providerFailure(status: number, code: unknown) {
  if (status === 403 && code === "SESSION_NOT_FRESH") {
    return denied(status, "reauthentication-required")
  }
  if (status === 400 && code === "PASSWORD_COMPROMISED") {
    return denied(status, "compromised")
  }
  return denied(status)
}

type RecoveryInput = {
  readonly method: "link" | "otp"
  readonly email: string
  readonly signal: AbortSignal
}
type RequestRecovery = (input: RecoveryInput) => Promise<boolean>
type FirstPassword = {
  readonly scope?: "verified-account"
  issue: (owner: SetupOwner, send: () => Promise<boolean>) => Promise<boolean>
  complete: (
    owner: SetupOwner,
    otp: string,
    password: string,
    signal: AbortSignal
  ) => Promise<boolean>
}
type DispatchRecovery = (input: globalThis.Request) => Promise<Response>
type CaptureRecovery = (value: string) => void | Promise<void>
const deliveryAttempt = new AsyncLocalStorage<{
  readonly method: RecoveryInput["method"]
  confirmed: boolean
}>()

/** Track only authenticated Security delivery, without retaining the private value. */
export function trackFixtureSecurityRecoveryCapture(
  method: RecoveryInput["method"],
  capture: CaptureRecovery
): CaptureRecovery {
  return async (value) => {
    await capture(value)
    const attempt = deliveryAttempt.getStore()
    if (attempt?.method === method) {
      attempt.confirmed = true
    }
  }
}

export function fixtureSecurityRecovery({
  origin,
  authCookiePrefix,
  otp,
  link
}: {
  readonly origin: string
  readonly authCookiePrefix: string
  readonly otp?: DispatchRecovery
  readonly link?: DispatchRecovery
}): RequestRecovery {
  return async ({ method, email, signal }) => {
    const dispatch = method === "otp" ? otp : link
    if (!dispatch || signal.aborted) {
      return false
    }
    const path =
      method === "otp"
        ? "/api/auth/email-otp/request-password-reset"
        : linkRecoveryRequestPath
    // The caller has already authenticated and resolved the recipient. Never forward
    // the browser's cookies or allow it to pick a recipient or reset callback.
    const request = new globalThis.Request(new URL(path, origin), {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(
        method === "otp"
          ? { email }
          : { email, redirectTo: linkRecoveryResetPath }
      ),
      signal,
      redirect: "error"
    })
    const attempt = { method, confirmed: false }
    const response = await deliveryAttempt.run(attempt, () =>
      method === "otp"
        ? handleFixtureRecovery(request, {
            url: new URL(request.url),
            origin,
            authCookiePrefix,
            dispatch
          })
        : handleFixturePasswordRecoveryLinkRequest(request, {
            requestTarget: path,
            origin,
            authCookiePrefix,
            dispatch
          })
    )
    signal.throwIfAborted()
    return response.status === 200 && attempt.confirmed
  }
}

async function readMutation(
  request: globalThis.Request,
  tag: Mutation["_tag"]
) {
  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    !request.body
  ) {
    return Option.none()
  }

  const reader = request.body.getReader()
  const deadline = AbortSignal.timeout(2000)
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  deadline.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(8192)
  let length = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (deadline.aborted) {
        return Option.none()
      }
      if (chunk.done) {
        const body: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, length)
          )
        )
        if (
          !body ||
          typeof body !== "object" ||
          globalThis.Array.isArray(body) ||
          "_tag" in body
        ) {
          return Option.none()
        }
        return decodeMutation(
          { ...body, _tag: tag },
          { onExcessProperty: "error" }
        )
      }
      if (chunk.value.byteLength > bytes.byteLength - length) {
        cancel()
        return Option.none()
      }
      bytes.set(chunk.value, length)
      length += chunk.value.byteLength
    }
  } catch {
    return Option.none()
  } finally {
    deadline.removeEventListener("abort", cancel)
    reader.releaseLock()
  }
}

function canUnlink(providerId: string, accountCount: number) {
  return providerId !== "credential" && accountCount > 1
}

function ownedSecurity(
  auth: SecurityProvider,
  {
    headers,
    userId,
    currentId,
    email,
    emailVerified,
    firstPassword,
    requestRecovery,
    signal
  }: {
    readonly headers: Headers
    readonly userId: string
    readonly currentId: string
    readonly firstPassword?: FirstPassword | undefined
    readonly emailVerified: boolean
    readonly email: string
    readonly requestRecovery?: RequestRecovery | undefined
    readonly signal: AbortSignal
  }
) {
  const listSessions = async () =>
    Array.filter(
      await auth.listSessions({ headers }),
      (row) => row.userId === userId
    )
  const listAccounts = async () =>
    Array.filter(
      await auth.listUserAccounts({ headers }),
      (row) => row.userId === userId
    )
  const setupOwner =
    emailVerified &&
    (firstPassword?.scope === "verified-account" || disposableEntryEmail(email))
      ? { email, userId, sessionId: currentId }
      : undefined
  const readAccounts = async () => {
    const accounts = await listAccounts()
    return {
      email,
      canChangePassword: Array.some(
        accounts,
        (row) => row.providerId === "credential"
      ),
      linkedAccounts: Array.map(accounts, (row) => ({
        accountId: row.id,
        providerId: row.providerId,
        canUnlink: canUnlink(row.providerId, accounts.length)
      })),
      linkableProviders: []
    }
  }
  const readSessions = async () => {
    const sessions = await listSessions()
    if (!Array.some(sessions, (row) => row.id === currentId)) {
      throw new APIError("UNAUTHORIZED")
    }
    return {
      sessions: Array.map(sessions, (row) => ({
        sessionId: row.id,
        current: row.id === currentId,
        createdAt: new Date(row.createdAt).toISOString(),
        expiresAt: new Date(row.expiresAt).toISOString(),
        userAgent: row.userAgent ?? null
      }))
    }
  }
  return {
    async read(scope: "accounts" | "sessions" | "all") {
      if (scope === "accounts") {
        return json(await readAccounts())
      }
      if (scope === "sessions") {
        return json(await readSessions())
      }
      const [
        { canChangePassword, linkedAccounts, linkableProviders },
        sessions
      ] = await Promise.all([readAccounts(), readSessions()])
      return json({
        canChangePassword,
        linkedAccounts,
        linkableProviders,
        ...sessions
      })
    },
    mutate(input: Mutation) {
      return Match.value(input).pipe(
        Match.tagsExhaustive({
          Password: async ({ currentPassword, newPassword }) => {
            const response = await auth.changePassword({
              headers,
              body: {
                currentPassword,
                newPassword,
                revokeOtherSessions: true
              },
              asResponse: true
            })
            if (!response.ok) {
              const raw: unknown = await response.json().catch(() => null)
              const code =
                raw && typeof raw === "object" && "code" in raw
                  ? raw.code
                  : undefined
              return providerFailure(response.status, code)
            }
            const cookies = response.headers.getSetCookie()
            return cookies.length > 0
              ? json({ confirmed: true }, { cookies })
              : denied(500)
          },
          Revoke: async ({ sessionId }) => {
            const sessions = await listSessions()
            const target = Array.findFirst(
              sessions,
              (row) => row.id === sessionId
            )
            if (Option.isNone(target)) {
              return denied(404)
            }
            if (target.value.id === currentId) {
              return denied(409)
            }
            const result = await auth.revokeSession({
              headers,
              body: { token: target.value.token }
            })
            const remaining = await listSessions()
            return result.status &&
              !Array.some(remaining, (row) => row.id === sessionId)
              ? json({ confirmed: true })
              : denied(409)
          },
          RevokeOthers: async () => {
            const result = await auth.revokeOtherSessions({ headers })
            return result.status ? json({ confirmed: true }) : denied(409)
          },
          RevokeAll: async () => {
            const result = await auth.revokeSessions({ headers })
            if (!result.status) {
              return denied(409)
            }

            // Confirm anonymous state and expire the active cookie without triggering
            // the Account plugin's sign-out hook for unrelated browser accounts.
            const response = await auth.getSession({
              headers,
              asResponse: true,
              query: { disableRefresh: true, disableCookieCache: true }
            })
            if (response.status !== 200 || (await response.json()) !== null) {
              return denied(409)
            }
            return json(
              { confirmed: true },
              { cookies: response.headers.getSetCookie() }
            )
          },
          FirstPassword: async ({ otp, newPassword }) => {
            if (
              !firstPassword ||
              !setupOwner ||
              Array.some(
                await listAccounts(),
                (row) => row.providerId === "credential"
              )
            )
              return denied(403)
            return (await firstPassword.complete(
              setupOwner,
              otp,
              newPassword,
              signal
            ))
              ? json({ confirmed: true })
              : denied(400)
          },
          Recovery: async ({ method }) => {
            if (!requestRecovery) return denied(503, "unavailable")
            if (
              !Array.some(
                await listAccounts(),
                (row) => row.providerId === "credential"
              )
            ) {
              if (
                method === "otp" &&
                firstPassword &&
                setupOwner &&
                (await firstPassword.issue(setupOwner, () =>
                  requestRecovery({ method, email, signal })
                ))
              )
                return json({ confirmed: true })
              return denied(503, "unavailable")
            }
            const confirmed = await requestRecovery({ method, email, signal })
            return confirmed
              ? json({ confirmed: true })
              : denied(503, "unavailable")
          },
          Link: () => denied(409, "unavailable"),
          Unlink: async ({ accountId }) => {
            const accounts = await listAccounts()
            const target = Array.findFirst(
              accounts,
              (row) => row.id === accountId
            )
            if (Option.isNone(target)) {
              return denied(404)
            }
            if (!canUnlink(target.value.providerId, accounts.length)) {
              return denied(409)
            }
            const result = await auth.unlinkAccount({
              headers,
              body: { accountId: target.value.id }
            })
            return result.status ? json({ confirmed: true }) : denied(409)
          }
        })
      )
    }
  }
}

export async function handleFixtureSecuritySettings(
  request: globalThis.Request,
  {
    requestOrigin,
    authOrigin,
    target,
    auth,
    readSession,
    firstPassword,
    requestRecovery
  }: {
    readonly requestOrigin: string
    readonly authOrigin: string
    readonly target: string | undefined
    readonly auth: SecurityProvider
    readonly readSession: ReadSession
    readonly firstPassword?: FirstPassword | undefined
    readonly requestRecovery?: RequestRecovery
  }
) {
  const url = new URL(request.url)
  let scope: "accounts" | "sessions" | "all" | undefined
  if (request.method === "GET") {
    if (url.pathname === securitySettingsPath) scope = "all"
    if (url.pathname === `${securitySettingsPath}/accounts`) scope = "accounts"
    if (url.pathname === `${securitySettingsPath}/sessions`) scope = "sessions"
  }
  const mutationTag =
    request.method === "POST" ? mutationTags.get(url.pathname) : undefined
  if (
    (mutationTag === "FirstPassword" && !firstPassword) ||
    (!scope && !mutationTag) ||
    target !== url.pathname ||
    url.href !== `${url.origin}${url.pathname}`
  ) {
    return denied(404)
  }

  const source = request.headers.get("Origin")
  const fetchSite = request.headers.get("Sec-Fetch-Site")
  if (
    url.origin !== requestOrigin ||
    (source !== null && source !== authOrigin) ||
    (!scope && source !== authOrigin) ||
    fetchSite === "cross-site" ||
    fetchSite === "same-site"
  ) {
    return denied(403)
  }

  try {
    const session = await readSession(request.headers)
    if (!session || session.user.id !== session.session.userId) {
      return denied(401)
    }

    const security = ownedSecurity(auth, {
      headers: request.headers,
      userId: session.user.id,
      currentId: session.session.id,
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      firstPassword,
      requestRecovery,
      signal: request.signal
    })
    if (scope) {
      return await security.read(scope)
    }
    if (!mutationTag) {
      return denied(404)
    }
    const input = await readMutation(request, mutationTag)
    return Option.isSome(input)
      ? await security.mutate(input.value)
      : denied(400)
  } catch (cause) {
    return cause instanceof APIError
      ? providerFailure(cause.statusCode, cause.body?.code)
      : denied(500)
  }
}
