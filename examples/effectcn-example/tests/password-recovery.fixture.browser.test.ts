import { Array } from "effect"
import type * as NodeServer from "@hono/node-server"
import { betterAuth } from "better-auth"
import { createAuthEndpoint } from "better-auth/api"
import { emailOTP } from "better-auth/plugins"
import { expect, it, vi } from "vitest"
import { fixture, startExample } from "../server/example"
import { fixtureEmailLink } from "../server/fixture-email-verification-link"
import {
  fixtureRecoveryApiError,
  fixtureRecoveryEligibility,
  handleFixtureRecovery
} from "../server/fixture-password-recovery"

const requestPath = "/api/auth/email-otp/request-password-reset"
const resetPath = "/api/auth/email-otp/reset-password"
const signInPath = "/api/auth/sign-in/email"
const sessionPath =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const otherEmail = "other-recovery@example.test"
const passwordlessEmail = "passwordless-recovery@example.test"
const newPassword = "synthetic-recovery-password"
const localOrigin = "http://127.0.0.1:4788"
const adapterCaptureMarker = "X-Recovery-Fixture-Adapter"
const fetchWitness = vi.hoisted(() => ({
  invoke: undefined as
    | ((request: globalThis.Request) => Promise<Response>)
    | undefined
}))

vi.mock("@hono/node-server", async (importOriginal) => {
  const adaptor = await importOriginal<typeof NodeServer>()
  return {
    ...adaptor,
    createAdaptorServer(
      options: Parameters<typeof adaptor.createAdaptorServer>[0]
    ) {
      return adaptor.createAdaptorServer({
        ...options,
        fetch(request, env) {
          if (request.headers.has(adapterCaptureMarker)) {
            fetchWitness.invoke = async (input) => {
              const result = await options.fetch(input, env)
              if (!(result instanceof Response))
                throw new TypeError("Expected a fixture response")
              return result
            }
          }
          return options.fetch(request, env)
        }
      })
    }
  }
})

type Call = {
  body?: object
  cookie?: string
  method?: string
  origin?: string
  site?: string
}

function requirePrivateTransport() {
  if (
    Array.some(
      [
        "DEBUG",
        "DEBUG_FILE",
        "NODE_DEBUG",
        "NODE_DEBUG_NATIVE",
        "PWDEBUG",
        "PWDEBUGIMPL"
      ],
      (name) => globalThis.Boolean(process.env[name])
    )
  ) {
    throw new Error(
      "Private recovery requires request diagnostics to be disabled"
    )
  }
}

async function safely<T>(step: string, run: () => Promise<T>) {
  try {
    return await run()
  } catch {
    throw new Error(`Recovery fixture failed: ${step}`)
  }
}

function recoveryFixture(origin: string) {
  async function call(path: string, options: Call = {}) {
    const { body, cookie, method = body ? "POST" : "GET", site } = options
    return safely("local HTTP request", () =>
      fetch(`${origin}${path}`, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
        headers: {
          Origin: options.origin ?? origin,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(site ? { "Sec-Fetch-Site": site } : {})
        },
        redirect: "manual",
        signal: AbortSignal.timeout(4000)
      })
    )
  }
  async function login({
    email,
    password
  }: {
    readonly email: string
    readonly password: string
  }) {
    const reply = await call(signInPath, { body: { email, password } })
    expect(reply.status).toBe(200)
    const cookie = Array.map(
      reply.headers.getSetCookie(),
      (value) => value.split(";", 1)[0]
    ).join("; ")
    if (!cookie) throw new Error("Expected a synthetic session cookie")
    return cookie
  }
  async function readSession(cookie?: string) {
    const reply = await call(sessionPath, cookie ? { cookie } : {})
    expect(reply.status).toBe(200)
    return safely("read session", async () => {
      const value: unknown = await reply.json()
      if (value === null) {
        return null
      }

      if (
        typeof value !== "object" ||
        !("session" in value) ||
        !("user" in value)
      ) {
        throw new Error("Unexpected synthetic session response")
      }
      const { session, user } = value
      if (
        typeof session !== "object" ||
        session === null ||
        !("id" in session) ||
        typeof session.id !== "string" ||
        typeof user !== "object" ||
        user === null ||
        !("id" in user) ||
        typeof user.id !== "string" ||
        !("emailVerified" in user) ||
        typeof user.emailVerified !== "boolean"
      ) {
        throw new Error("Unexpected synthetic session identity")
      }
      return {
        sessionId: session.id,
        userId: user.id,
        emailVerified: user.emailVerified
      }
    })
  }
  return { call, login, readSession }
}

function recoveryRequest(cookie?: string) {
  return new globalThis.Request(`${localOrigin}${requestPath}`, {
    method: "POST",
    headers: {
      Origin: localOrigin,
      "Content-Type": "application/json",
      ...(cookie === undefined ? {} : { Cookie: cookie })
    },
    body: JSON.stringify({ email: fixture.email })
  })
}

function streamedRecoveryRequest(
  body: ReadableStream<Uint8Array>,
  origin = localOrigin
) {
  const target = new URL(`${origin}${requestPath}`)
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body,
    duplex: "half"
  }
  return new globalThis.Request(target, init)
}

function providerWitness() {
  let dispatches = 0
  return {
    count: () => dispatches,
    run: (request: globalThis.Request) =>
      handleFixtureRecovery(request, new URL(request.url), {
        origin: localOrigin,
        authCookiePrefix: "better-auth-effect-example",
        dispatch() {
          dispatches += 1
          return Promise.resolve(Response.json({ success: true }))
        }
      })
  }
}

async function positive(reply: Response) {
  expect(reply.status).toBe(200)
  expect(reply.headers.getSetCookie()).toHaveLength(0)
  expect(reply.headers.has("Location")).toBe(false)
  expect(reply.headers.get("Cache-Control")).toBe("no-store")
  const data: unknown = await safely("read recovery acknowledgement", () =>
    reply.json()
  )
  const accepted =
    typeof data === "object" &&
    data !== null &&
    Object.keys(data).length === 1 &&
    "success" in data &&
    data.success === true
  expect(accepted).toBe(true)
}

async function expectIngressRejection(reply: Response, status: number) {
  expect(reply.status).toBe(status)
  expect(reply.headers.get("Cache-Control")).toBe("no-store")
  expect(reply.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(reply.headers.has("Set-Cookie") || reply.headers.has("Location")).toBe(
    false
  )
  expect(
    Object.is(await reply.text(), '{"error":"Password recovery not confirmed"}')
  ).toBe(true)
}

it("limits streamed recovery JSON by bytes and dispatches only an in-budget body", async () => {
  const encode = new TextEncoder()
  const chunk = encode.encode(JSON.stringify({ email: fixture.email }))
  const sample = (bytes: number) => {
    const padding = new Uint8Array(bytes - chunk.length).fill(32)
    return streamedRecoveryRequest(
      new ReadableStream({
        start(controller) {
          controller.enqueue(chunk)
          controller.enqueue(padding)
          controller.close()
        }
      })
    )
  }
  const witness = providerWitness()
  await expectIngressRejection(await witness.run(sample(4097)), 413)
  expect(witness.count()).toBe(0)
  await positive(await witness.run(sample(4096)))
  expect(witness.count()).toBe(1)
})

it("preserves Request.json decoding for an otherwise valid JSON envelope", async () => {
  const encoder = new TextEncoder()
  const prefix = encoder.encode('{"email":"synthetic-')
  const suffix = encoder.encode('@example.test"}')
  const request = streamedRecoveryRequest(
    new ReadableStream({
      start(controller) {
        controller.enqueue(prefix)
        controller.enqueue(new Uint8Array([255]))
        controller.enqueue(suffix)
        controller.close()
      }
    })
  )
  let matchesBaseline = false
  const reply = await handleFixtureRecovery(request, new URL(request.url), {
    origin: localOrigin,
    authCookiePrefix: "better-auth-effect-example",
    async dispatch(input) {
      const dto: unknown = await input.json()
      matchesBaseline =
        typeof dto === "object" &&
        dto !== null &&
        "email" in dto &&
        dto.email === "synthetic-\uFFFD@example.test"
      return Response.json({ success: true })
    }
  })
  await positive(reply)
  expect(matchesBaseline).toBe(true)
})

it("bounds a waiting body without delaying a ready request or entering provider dispatch", async () => {
  vi.useFakeTimers()
  const state = { cancelled: false }
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  try {
    const witness = providerWitness()
    const incomplete = streamedRecoveryRequest(
      new ReadableStream({
        start(open) {
          controller = open
        },
        cancel() {
          state.cancelled = true
        }
      })
    )
    const pending = witness.run(incomplete)
    await positive(await witness.run(recoveryRequest()))
    expect(witness.count()).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    if (!controller) throw new Error("Expected the synthetic input stream")
    if (!state.cancelled) controller.close()
    await expectIngressRejection(await pending, 408)
    expect(state.cancelled).toBe(true)
    expect(incomplete.body?.locked).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(witness.count()).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

it("leaves the shared link queue available while recovery is still reading", async () => {
  requirePrivateTransport()
  const app = await safely("start opted-in fixture", () =>
    startExample({
      port: 0,
      database: "fixture",
      captureVerificationLink: () => undefined,
      capturePasswordRecoveryOtp: () => undefined
    })
  )
  try {
    await safely("capture fixture adapter", () =>
      fetch(`${app.origin}/`, {
        headers: { [adapterCaptureMarker]: "1" },
        redirect: "manual"
      })
    )
    const invoke = fetchWitness.invoke
    if (!invoke) throw new Error("Fixture adapter callback was not captured")
    vi.useFakeTimers()
    const pulled = Promise.withResolvers<boolean>()
    const pending = invoke(
      streamedRecoveryRequest(
        new ReadableStream(
          {
            pull() {
              pulled.resolve(true)
            }
          },
          { highWaterMark: 0 }
        ),
        app.origin
      )
    )
    await pulled.promise

    const reading = invoke(
      new globalThis.Request(`${app.origin}${sessionPath}`)
    )
    const early = Promise.race([
      reading.then((reply) => reply.status === 200),
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(false)
        }, 1000)
      })
    ])
    await vi.advanceTimersByTimeAsync(2000)
    expect((await pending).status).toBe(408)
    expect(await early).toBe(true)
    expect((await reading).status).toBe(200)
  } finally {
    fetchWitness.invoke = undefined
    vi.useRealTimers()
    await safely("close opted-in fixture", app.close)
  }
})

it("admits unrelated valid cookie names without sending values to the provider", async () => {
  let calls = 0
  let carriesCookie = false
  const run = (cookie: string) =>
    handleFixtureRecovery(
      recoveryRequest(cookie),
      new URL(`${localOrigin}${requestPath}`),
      {
        origin: localOrigin,
        authCookiePrefix: "better-auth-effect-example",
        dispatch(input) {
          calls += 1
          carriesCookie = input.headers.has("Cookie")
          return Promise.resolve(Response.json({ success: true }))
        }
      }
    )
  await positive(await run("preference=synthetic"))
  expect(carriesCookie).toBe(false)
  expect((await run("invalid name=synthetic")).status).toBe(403)
  expect(calls).toBe(1)
})

it("redacts a provider fault only while dispatching an admitted recovery request", async () => {
  requirePrivateTransport()
  const auth = betterAuth({
    baseURL: localOrigin,
    secret: "synthetic-fixture-secret-not-used-outside-this-test",
    logger: { disabled: true },
    onAPIError: fixtureRecoveryApiError,
    plugins: [
      emailOTP({ sendVerificationOTP: () => Promise.resolve() }),
      fixtureRecoveryEligibility(() => {
        throw new Error("synthetic fixture provider fault")
      })
    ]
  })
  const link = fixtureEmailLink(localOrigin, () => undefined)
  const log = vi.spyOn(console, "error").mockReturnValue(undefined)
  try {
    const reply = await handleFixtureRecovery(
      recoveryRequest(),
      new URL(`${localOrigin}${requestPath}`),
      {
        origin: localOrigin,
        authCookiePrefix: "better-auth-effect-example",
        dispatch: (input) => link.serialize(() => auth.handler(input))
      }
    )
    expect(reply.status).toBe(500)
    expect(
      reply.headers.has("Set-Cookie") || reply.headers.has("Location")
    ).toBe(false)
    expect(
      Object.is(
        await reply.text(),
        '{"error":"Password recovery not confirmed"}'
      )
    ).toBe(true)
    expect(log).toHaveBeenCalledTimes(0)
    // Control: the same synthetic fault outside the recovery boundary keeps
    // Better Call's default response and intercepted diagnostic behavior.
    const outside = await auth.handler(recoveryRequest())
    expect(outside.status).toBe(500)
    expect(Object.is(await outside.text(), "")).toBe(true)
    expect(log).toHaveBeenCalledTimes(1)
  } finally {
    log.mockRestore()
  }
})

it("stops an ineligible completion before the downstream reset handler", async () => {
  requirePrivateTransport()
  let entered = 0
  const auth = betterAuth({
    baseURL: localOrigin,
    secret: "synthetic-fixture-secret-not-used-outside-this-test",
    logger: { disabled: true },
    plugins: [
      {
        id: "recovery-completion-witness",
        endpoints: {
          witnessReset: createAuthEndpoint(
            "/email-otp/reset-password",
            { method: "POST" },
            (ctx) => {
              entered += 1
              return Promise.resolve(ctx.json({ success: true }))
            }
          )
        }
      },
      fixtureRecoveryEligibility((email) => email === fixture.email)
    ]
  })
  const attempt = (email: string) => {
    const target = new URL(`${localOrigin}${resetPath}`)
    const request = new globalThis.Request(target, {
      method: "POST",
      headers: { Origin: localOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp: "000000", password: newPassword })
    })
    return handleFixtureRecovery(request, target, {
      origin: localOrigin,
      authCookiePrefix: "better-auth-effect-example",
      dispatch: (input) => auth.handler(input)
    })
  }
  expect((await attempt(passwordlessEmail)).status).toBe(400)
  expect(entered).toBe(0)
  await positive(await attempt(fixture.email))
  expect(entered).toBe(1)
})

it("completes recovery without a new session and invalidates only the target's previous sessions", async () => {
  requirePrivateTransport()
  let code: string | undefined
  let delivered = 0
  const app = await safely("start disposable fixture", () =>
    startExample({
      port: 0,
      database: "fixture",
      capturePasswordRecoveryOtp(otp) {
        code = otp
        delivered += 1
      }
    })
  )
  try {
    const { call, login, readSession } = recoveryFixture(app.origin)
    const signedUp = await call("/api/auth/sign-up/email", {
      body: {
        name: "Unrelated recovery fixture",
        username: "unrelated.recovery",
        email: otherEmail,
        password: fixture.password
      }
    })
    expect(signedUp.status).toBe(200)
    const first = await login({
      email: fixture.email,
      password: fixture.password
    })
    const second = await login({
      email: fixture.email,
      password: fixture.password
    })
    const other = await login({ email: otherEmail, password: fixture.password })
    const [a, b, unrelated] = await Promise.all([
      readSession(first),
      readSession(second),
      readSession(other)
    ])
    if (!a || !b || !unrelated)
      throw new Error("Expected three distinct fixture sessions")
    expect(
      a.sessionId !== b.sessionId &&
        a.userId === b.userId &&
        a.userId !== unrelated.userId
    ).toBe(true)
    expect(a.emailVerified).toBe(false)
    const status = await call(requestPath, {
      body: { email: fixture.email },
      cookie: other
    })
    expect(status.status).toBe(403)
    expect(delivered).toBe(0)

    await positive(
      await call(requestPath, {
        body: { email: "missing-recovery@example.test" }
      })
    )
    expect(delivered).toBe(0)
    await positive(
      await call(requestPath, { body: { email: passwordlessEmail } })
    )
    expect(delivered).toBe(0)
    await positive(await call(requestPath, { body: { email: fixture.email } }))
    expect(delivered).toBe(1)
    if (!code) throw new Error("Expected private fixture recovery delivery")

    const credentials = {
      email: fixture.email,
      otp: code,
      password: newPassword
    }
    expect(
      (await call(resetPath, { body: credentials, cookie: first })).status
    ).toBe(403)
    const before = await readSession(first)
    expect(before?.sessionId === a.sessionId && !before.emailVerified).toBe(
      true
    )
    await positive(await call(resetPath, { body: credentials }))
    code = undefined
    const rejectedReplay = await call(resetPath, {
      body: { ...credentials, password: "another-synthetic-password" }
    })
    expect(rejectedReplay.status).toBe(400)
    expect(
      rejectedReplay.headers.has("Set-Cookie") ||
        rejectedReplay.headers.has("Location")
    ).toBe(false)
    expect(Object.is(await readSession(), null)).toBe(true)
    const stale = await Promise.all([readSession(first), readSession(second)])
    expect(Array.every(stale, (value) => value === null)).toBe(true)
    expect((await call("/settings/account", { cookie: first })).status).toBe(
      303
    )
    expect((await call("/settings/account", { cookie: second })).status).toBe(
      303
    )
    const preserved = await readSession(other)
    expect(
      preserved?.sessionId === unrelated.sessionId &&
        preserved.userId === unrelated.userId
    ).toBe(true)
    expect((await call("/settings/account", { cookie: other })).status).toBe(
      200
    )
    expect(
      (
        await call(signInPath, {
          body: { email: fixture.email, password: fixture.password }
        })
      ).status
    ).toBe(401)
    const freshCookie = await login({
      email: fixture.email,
      password: newPassword
    })
    const fresh = await readSession(freshCookie)
    expect(
      fresh?.userId === a.userId &&
        fresh.sessionId !== a.sessionId &&
        fresh.sessionId !== b.sessionId &&
        fresh.emailVerified
    ).toBe(true)
    expect(delivered).toBe(1)
  } finally {
    await safely("close disposable fixture", app.close)
  }
})

it("rejects invalid requests and isolates recovery from other OTP purposes", async () => {
  requirePrivateTransport()
  let delivered = 0
  const app = await safely("start opt-in fixture", () =>
    startExample({
      port: 0,
      database: "fixture",
      capturePasswordRecoveryOtp() {
        delivered += 1
      }
    })
  )
  try {
    const { call } = recoveryFixture(app.origin)
    const body = { email: fixture.email }
    // The ineligible address is an existing user, not just another unknown email.
    const duplicateSignup = await call("/api/auth/sign-up/email", {
      body: {
        name: "Passwordless fixture witness",
        username: "passwordless.recovery",
        email: passwordlessEmail,
        password: newPassword
      }
    })
    expect(duplicateSignup.status).toBe(422)
    for (const reply of await Promise.all([
      call(requestPath, { body, origin: "http://127.0.0.1:1" }),
      call(requestPath, { body, site: "cross-site" }),
      call(requestPath, {
        body,
        cookie: "better-auth-effect-example.session_token=invalid"
      })
    ]))
      expect(reply.status).toBe(403)
    expect((await call(`${requestPath}?source=fixture`, { body })).status).toBe(
      404
    )
    expect((await call(requestPath)).status).toBe(404)
    expect(
      (
        await call(requestPath, {
          body: { ...body, type: "email-verification" }
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call("/api/auth/email-otp/send-verification-otp", {
          body: { ...body, type: "forget-password" }
        })
      ).status
    ).toBe(401)
    expect(
      (
        await call(resetPath, {
          body: {
            email: passwordlessEmail,
            otp: "000000",
            password: newPassword
          }
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call(signInPath, {
          body: { email: passwordlessEmail, password: newPassword }
        })
      ).status
    ).toBe(401)
    expect(delivered).toBe(0)
  } finally {
    await safely("close disposable fixture", app.close)
  }
})

it.each([undefined, "http://127.0.0.1:3100"])(
  "keeps recovery closed outside the direct opt-in (%s)",
  async (publicOrigin) => {
    requirePrivateTransport()
    let delivered = 0
    const app = await safely("start closed fixture", () =>
      startExample({
        port: 0,
        database: "fixture",
        ...(publicOrigin
          ? {
              publicOrigin,
              capturePasswordRecoveryOtp() {
                delivered += 1
              }
            }
          : {})
      })
    )
    try {
      const { call } = recoveryFixture(app.origin)
      expect(
        (await call(requestPath, { body: { email: fixture.email } })).status
      ).toBe(404)
      expect(
        (
          await call(resetPath, {
            body: { email: fixture.email, otp: "000000", password: newPassword }
          })
        ).status
      ).toBe(404)
      expect(delivered).toBe(0)
    } finally {
      await safely("close disposable fixture", app.close)
    }
  }
)
