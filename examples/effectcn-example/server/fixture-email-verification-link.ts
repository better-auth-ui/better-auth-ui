import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api"
import { Array, Clock, Effect, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { createHash } from "node:crypto"

const sendPath = "/send-verification-email"
const verifyPath = "/verify-email"
const lifetime = 300
const maxPending = 64

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex")

export type CaptureVerificationLink = (link: string) => void | Promise<void>

const Owner = Schema.Struct({
  sessionId: Schema.String,
  userId: Schema.String,
  email: Schema.String
})
const PendingLink = Owner.mapFields((fields) => ({
  ...fields,
  issuance: Schema.String,
  hash: Schema.String,
  expires: Schema.Number
}))
type Pending = typeof PendingLink.Type

const Phase = Schema.TaggedUnion({
  AwaitingOwner: {},
  Authorized: { owner: Owner },
  Issued: { owner: Owner, pending: PendingLink },
  AwaitingMatch: { issuance: Schema.String },
  Matched: { issuance: Schema.String, pending: PendingLink }
})

type Attempt = { phase: typeof Phase.Type }

type HandleOptions = {
  readonly url: globalThis.URL
  readonly provider: Provider
}

type EmailVerification = NonNullable<BetterAuthOptions["emailVerification"]>

export type FixtureEmailLink = {
  plugin: BetterAuthPlugin
  emailVerification: EmailVerification
  serialize: <T>(run: () => Promise<T>) => Promise<T>
  handle: {
    (request: globalThis.Request, options: HandleOptions): Promise<Response>
    (
      request: globalThis.Request,
      url: globalThis.URL,
      provider: Provider
    ): Promise<Response>
  }
  matches: (path: string) => boolean
}

type Provider = {
  send: (headers: Headers, email: string) => Promise<Response>
  verify: (headers: Headers, token: string) => Promise<Response>
}

function reply(status: number) {
  return Response.json(
    status === 200
      ? { status: true }
      : { error: "Verification request not confirmed" },
    {
      status,
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
    }
  )
}

function failureStatus(status: number) {
  return Array.contains([400, 401, 403, 429], status) ? status : 500
}

const issueLink = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom
  const issuance = yield* random.uuidV4()
  const now = yield* Clock.currentTimeMillis

  return { issuance, expires: now + lifetime * 1000 }
}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

export function fixtureEmailLink(
  origin: string,
  capture: CaptureVerificationLink
): FixtureEmailLink {
  const pending = new Map<string, Pending>()
  let active: Attempt | undefined
  let tail = Promise.resolve()

  function serialize<T>(run: () => Promise<T>) {
    const result = tail.then(run)
    tail = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  const before = createAuthMiddleware(async (ctx) => {
    const { authCookies, secret, internalAdapter } = ctx.context
    // Use the provider's signed cookie and SQLite read, not getSession's
    // expired-session cleanup, cache or refresh paths.
    const credential = await ctx.getSignedCookie(
      authCookies.sessionToken.name,
      secret
    )
    const current = credential
      ? await internalAdapter.findSession(credential)
      : null
    const now = Effect.runSync(Clock.currentTimeMillis)
    if (
      !current ||
      current.session.userId !== current.user.id ||
      current.session.expiresAt.getTime() <= now
    ) {
      throw new APIError("UNAUTHORIZED")
    }
    if (current.user.emailVerified) {
      throw new APIError("FORBIDDEN")
    }

    const attempt = active
    if (!attempt) {
      throw new APIError("FORBIDDEN")
    }
    const phase = attempt.phase
    const owner = {
      sessionId: current.session.id,
      userId: current.user.id,
      email: current.user.email
    }

    if (
      ctx.path === sendPath &&
      (Phase.guards.AwaitingOwner(phase) ||
        Phase.guards.Authorized(phase) ||
        Phase.guards.Issued(phase))
    ) {
      const body: unknown = ctx.body
      if (
        !body ||
        typeof body !== "object" ||
        !("email" in body) ||
        body.email !== owner.email
      ) {
        throw new APIError("FORBIDDEN")
      }

      for (const [key, issued] of pending) {
        if (issued.expires <= now) {
          pending.delete(key)
        }
      }
      if (pending.size >= maxPending && !pending.has(owner.sessionId)) {
        throw new APIError("TOO_MANY_REQUESTS")
      }

      attempt.phase = Phase.guards.Issued(phase)
        ? Phase.cases.Issued.make({ owner, pending: phase.pending })
        : Phase.cases.Authorized.make({ owner })
      ctx.context.session = current
    } else if (
      ctx.path === verifyPath &&
      (Phase.guards.AwaitingMatch(phase) || Phase.guards.Matched(phase))
    ) {
      const maybeIssued = Option.fromUndefinedOr(pending.get(owner.sessionId))
      const token: unknown = ctx.query?.["token"]
      if (
        Option.isNone(maybeIssued) ||
        !(maybeIssued.value.expires > now) ||
        maybeIssued.value.userId !== owner.userId ||
        maybeIssued.value.email !== owner.email ||
        maybeIssued.value.issuance !== phase.issuance ||
        typeof token !== "string" ||
        maybeIssued.value.hash !== digest(token)
      ) {
        throw new APIError("FORBIDDEN")
      }

      attempt.phase = Phase.cases.Matched.make({
        issuance: phase.issuance,
        pending: maybeIssued.value
      })
    } else {
      throw new APIError("FORBIDDEN")
    }
  })

  const plugin: BetterAuthPlugin = {
    id: "fixture-email-link",
    hooks: {
      before: [
        {
          matcher: ({ path }) => path === sendPath || path === verifyPath,
          handler: before
        }
      ]
    }
  }

  const emailVerification: EmailVerification = {
    expiresIn: lifetime,
    sendOnSignUp: false,
    sendOnSignIn: false,
    autoSignInAfterVerification: false,
    async sendVerificationEmail({ user, token, url }) {
      const attempt = active
      const phase = attempt?.phase
      if (
        !attempt ||
        !phase ||
        !(Phase.guards.Authorized(phase) || Phase.guards.Issued(phase))
      ) {
        throw new APIError("INTERNAL_SERVER_ERROR")
      }
      const owner = phase.owner
      if (user.id !== owner.userId || user.email !== owner.email) {
        throw new APIError("INTERNAL_SERVER_ERROR")
      }

      const link = new globalThis.URL(url)
      if (
        link.origin !== origin ||
        link.pathname !== `/api/auth${verifyPath}` ||
        link.searchParams.get("token") !== token
      ) {
        throw new APIError("INTERNAL_SERVER_ERROR")
      }

      // Even if two sends produce the same provider token, accept only the
      // particular delivery bound to this session. Never supply a redirect.
      const { issuance, expires } = Effect.runSync(issueLink)
      link.searchParams.delete("callbackURL")
      link.searchParams.set("issuance", issuance)
      try {
        await capture(link.href)
      } catch {
        throw new APIError("INTERNAL_SERVER_ERROR")
      }

      const current = attempt.phase
      if (Phase.guards.Authorized(current) || Phase.guards.Issued(current)) {
        attempt.phase = Phase.cases.Issued.make({
          owner: current.owner,
          pending: { ...current.owner, issuance, hash: digest(token), expires }
        })
      }
    }
  }

  function handle(
    request: globalThis.Request,
    options: HandleOptions
  ): Promise<Response>
  function handle(
    request: globalThis.Request,
    url: globalThis.URL,
    provider: Provider
  ): Promise<Response>
  function handle(
    request: globalThis.Request,
    ...args:
      | [options: HandleOptions]
      | [url: globalThis.URL, provider: Provider]
  ) {
    const options =
      args.length === 1 ? args[0] : { url: args[0], provider: args[1] }
    return handleRequest(request, options)
  }

  async function handleRequest(
    request: globalThis.Request,
    { url, provider }: HandleOptions
  ) {
    const send = url.pathname === `/api/auth${sendPath}`
    if (request.method !== (send ? "POST" : "GET")) {
      return reply(404)
    }

    // The direct server APIs do not pass through Better Auth's HTTP origin
    // middleware. Admit same-origin requests, plus direct link navigation.
    const requestOrigin = request.headers.get("Origin")
    const site = request.headers.get("Sec-Fetch-Site")
    if (
      url.origin !== origin ||
      (send
        ? requestOrigin !== origin
        : requestOrigin !== null && requestOrigin !== origin) ||
      site === "cross-site" ||
      site === "same-site"
    ) {
      return reply(403)
    }

    const headers = request.headers
    let run: () => Promise<Response>
    let attempt: Attempt
    if (send) {
      if (
        url.search ||
        headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !==
          "application/json"
      ) {
        return reply(400)
      }

      const input: unknown = await request.json().catch(() => null)
      if (
        !input ||
        typeof input !== "object" ||
        Object.keys(input).length !== 1 ||
        !("email" in input) ||
        typeof input.email !== "string"
      ) {
        return reply(400)
      }
      const { email } = input
      attempt = { phase: Phase.cases.AwaitingOwner.make({}) }
      run = () => provider.send(headers, email)
    } else {
      const token = url.searchParams.get("token")
      const issuance = url.searchParams.get("issuance")
      if (url.searchParams.size !== 2 || !token || !issuance) {
        return reply(400)
      }

      attempt = { phase: Phase.cases.AwaitingMatch.make({ issuance }) }
      run = () => provider.verify(headers, token)
    }

    return serialize(async () => {
      active = attempt
      try {
        const response = await run()
        if (
          response.headers.has("set-cookie") ||
          response.headers.has("location")
        ) {
          return reply(500)
        }
        if (response.status !== 200) {
          return reply(failureStatus(response.status))
        }

        const body: unknown = await response.json()
        if (
          typeof body !== "object" ||
          !body ||
          !("status" in body) ||
          body.status !== true
        ) {
          return reply(500)
        }

        return Phase.match(attempt.phase, {
          AwaitingOwner: () => reply(500),
          Authorized: () => reply(500),
          Issued: ({ pending: issued }) => {
            pending.set(issued.sessionId, issued)
            return reply(200)
          },
          AwaitingMatch: () => reply(500),
          Matched: ({ pending: matched }) => {
            pending.delete(matched.sessionId)
            return reply(200)
          }
        })
      } catch (error) {
        return reply(isAPIError(error) ? failureStatus(error.statusCode) : 500)
      } finally {
        active = undefined
      }
    })
  }

  return {
    plugin,
    emailVerification,
    serialize,
    handle,
    matches: (path: string) =>
      path === `/api/auth${sendPath}` || path === `/api/auth${verifyPath}`
  }
}
