import type * as NodeServer from "@hono/node-server"
import { Array, Order } from "effect"
import type { APIRequestContext, APIResponse } from "playwright"
import { afterEach, expect, it, vi } from "vitest"
import { startExample } from "../server/example"

const auth = "/api/auth"
const sendPath = `${auth}/send-verification-email`
const verifyPath = `${auth}/verify-email`
const otpSendPath = `${auth}/email-otp/send-verification-otp`
const otpVerifyPath = `${auth}/email-otp/verify-email`
const signOutPath = `${auth}/sign-out`
const overlapHeader = "X-Fixture-Overlap-Step"
const verificationEpoch = new Date("2040-01-01T00:00:00.000Z").getTime()

const forwarded = vi.hoisted(() => new Map<string, () => void>())

// Keep real loopback HTTP and the real fixture handler. Acknowledge only
// forwarding of a public test marker, never read the request URL/body/cookie.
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
          const result = options.fetch(request, env)
          const mark = request.headers.get(overlapHeader)
          if (mark) forwarded.get(mark)?.()
          return result
        }
      })
    }
  }
})
const credentials = {
  email: "link@example.test",
  password: "synthetic-link-password"
}
const registration = {
  ...credentials,
  name: "Link fixture",
  username: "fixture.link"
}

afterEach(() => {
  vi.useRealTimers()
})

type Delivery = {
  readonly count: number
  latestLink: () => string
  takeOtp: () => string
}

function requirePrivateTransport() {
  const env = process.env
  const debugFlags = ["PWDEBUG", "PWDEBUGIMPL"]
  if (
    env["DEBUG"] ||
    env["DEBUG_FILE"] ||
    env["NODE_DEBUG"] ||
    env["NODE_DEBUG_NATIVE"] ||
    Array.some(debugFlags, (name) =>
      globalThis.Boolean(
        env[name] ||
          env[`npm_config_${name.toLowerCase()}`] ||
          env[`npm_package_config_${name.toLowerCase()}`]
      )
    )
  ) {
    throw new Error(
      "Private fixture requires request diagnostics to be disabled"
    )
  }
}

const requestFailure = "Private fixture request failed"
const responseFailure = "Invalid private fixture JSON response"

type FixtureCaller = Pick<APIRequestContext, "get" | "post">

async function privateCall<T>(run: () => Promise<T>, message = requestFailure) {
  try {
    return await run()
  } catch {
    // Playwright exceptions can carry request diagnostics even with DEBUG off.
    throw new Error(message)
  }
}

function privateCaller(context: FixtureCaller): FixtureCaller {
  return {
    get: (...args) => privateCall(() => context.get(...args)),
    post: (...args) => privateCall(() => context.post(...args))
  }
}

function privateJson(response: Pick<APIResponse, "json">): Promise<unknown> {
  return privateCall<unknown>(() => response.json(), responseFailure)
}

async function withFixture(
  run: (
    caller: () => Promise<FixtureCaller>,
    delivery: Delivery
  ) => Promise<void>,
  mode: "enabled" | "default" | "proxy" | "capture-fails" = "enabled",
  afterLink?: () => Promise<void>
) {
  requirePrivateTransport()
  const { request } = await import("playwright")
  let link: string | undefined
  let count = 0
  let otp: string | undefined
  const example = await startExample({
    port: 0,
    database: "fixture",
    captureVerificationOtp: (code) => {
      otp = code
    },
    ...(mode !== "default" && {
      captureVerificationLink: (value: string) => {
        if (mode === "capture-fails") {
          return Promise.reject(new Error("Private delivery failed"))
        }

        link = value
        count++
        return afterLink?.()
      }
    }),
    ...(mode === "proxy" && { publicOrigin: "http://127.0.0.1:1" })
  })
  const contexts: APIRequestContext[] = []
  try {
    await run(
      async () => {
        const context = await privateCall(() =>
          request.newContext({
            baseURL: example.origin,
            extraHTTPHeaders: { Origin: example.origin },
            maxRedirects: 0
          })
        )
        contexts.push(context)
        return privateCaller(context)
      },
      {
        get count() {
          return count
        },
        latestLink() {
          if (!link) throw new Error("No private link delivered")
          return link
        },
        takeOtp() {
          const code = otp
          otp = undefined
          if (!code) throw new Error("No private OTP delivered")
          return code
        }
      }
    )
  } finally {
    try {
      await Promise.all(
        Array.map(contexts, (context) => privateCall(() => context.dispose()))
      )
    } finally {
      await example.close()
    }
  }
}

function send(caller: FixtureCaller, data?: object) {
  return caller.post(sendPath, { data: data ?? { email: credentials.email } })
}

function confirm(
  caller: FixtureCaller,
  {
    link,
    headers
  }: {
    readonly link: string
    readonly headers?: globalThis.Record<string, string>
  }
) {
  return caller.get(link, headers ? { headers } : undefined)
}

function prepareOtp(caller: FixtureCaller) {
  return caller.post(otpSendPath, {
    data: { email: credentials.email, type: "email-verification" }
  })
}

function confirmOtp(
  caller: FixtureCaller,
  {
    otp,
    headers
  }: {
    readonly otp: string
    readonly headers?: globalThis.Record<string, string>
  }
) {
  return caller.post(otpVerifyPath, {
    data: { email: credentials.email, otp },
    ...(headers && { headers })
  })
}

function hasOnlyField(body: unknown, key: string, value: boolean | string) {
  return (
    typeof body === "object" &&
    body !== null &&
    Object.keys(body).length === 1 &&
    Object.hasOwn(body, key) &&
    (body as globalThis.Record<string, unknown>)[key] === value
  )
}

async function expectOtp(response: APIResponse) {
  expect(response.status()).toBe(200)
  expect(response.headers()["cache-control"]).toBe("no-store")
  expect(hasOnlyField(await privateJson(response), "status", true)).toBe(true)
}

async function reply(response: APIResponse, status: number) {
  expect(response.status()).toBe(status)
  expect(response.headers()["cache-control"]).toBe("no-store")
  expect(response.headers()["referrer-policy"]).toBe("no-referrer")
  expect(
    Array.every(Object.keys(response.headers()), (name) =>
      Array.contains(
        [
          "cache-control",
          "referrer-policy",
          "content-type",
          "content-length",
          "date",
          "connection",
          "keep-alive",
          "transfer-encoding"
        ],
        name
      )
    )
  ).toBe(true)
  const body = await privateJson(response)
  expect(
    status === 200
      ? hasOnlyField(body, "status", true)
      : hasOnlyField(body, "error", "Verification request not confirmed")
  ).toBe(true)
}

async function session(caller: FixtureCaller) {
  const response = await caller.get(
    `${auth}/get-session?disableRefresh=true&disableCookieCache=true`
  )
  expect(response.status()).toBe(200)
  const body = await privateJson(response)
  if (body === null) {
    return null
  }

  if (typeof body !== "object" || !("session" in body) || !("user" in body))
    throw new Error("Missing fixture session")
  const { session: record, user } = body
  if (
    typeof record !== "object" ||
    !record ||
    !("id" in record) ||
    typeof record.id !== "string" ||
    !("userId" in record) ||
    typeof record.userId !== "string" ||
    !("updatedAt" in record) ||
    typeof record.updatedAt !== "string" ||
    typeof user !== "object" ||
    !user ||
    !("id" in user) ||
    typeof user.id !== "string" ||
    !("emailVerified" in user) ||
    typeof user.emailVerified !== "boolean"
  )
    throw new Error("Invalid fixture session")
  expect(Object.is(record.userId, user.id)).toBe(true)
  return {
    id: record.id,
    updatedAt: record.updatedAt,
    userId: user.id,
    verified: user.emailVerified
  }
}

async function register(caller: FixtureCaller) {
  expect(
    (
      await caller.post(`${auth}/sign-up/email`, { data: registration })
    ).status()
  ).toBe(200)
}

const fail = () => Promise.reject(new Error("Synthetic diagnostic sentinel"))

it("replaces transport and JSON parse failures without retaining diagnostic causes", async () => {
  const caller = privateCaller({ get: fail, post: fail })
  for (const [run, message] of [
    [() => caller.get("/"), requestFailure],
    [() => caller.post("/"), requestFailure],
    [() => privateJson({ json: fail }), responseFailure]
  ] as const) {
    const sanitized = await run().then(
      () => false,
      (error: unknown) =>
        error instanceof Error &&
        error.message === message &&
        !("cause" in error)
    )
    expect(sanitized).toBe(true)
  }
})

it.each(["default", "proxy"] as const)(
  "leaves link routes disabled in %s fixtures",
  (mode) =>
    withFixture(async (caller, delivery) => {
      const context = await caller()
      expect((await send(context)).status()).toBe(404)
      expect((await context.get(verifyPath)).status()).toBe(404)
      expect(delivery.count).toBe(0)
    }, mode)
)

it("only delivers on explicit requests and binds each issuance to the initiating session", () =>
  withFixture(async (caller, delivery) => {
    const owner = await caller()
    const sibling = await caller()
    const other = await caller()
    const anonymous = await caller()
    vi.setSystemTime(verificationEpoch)
    await register(owner)
    expect(
      (
        await sibling.post(`${auth}/sign-in/email`, { data: credentials })
      ).status()
    ).toBe(200)
    expect(
      (
        await other.post(`${auth}/sign-up/email`, {
          data: {
            ...registration,
            email: "other-link@example.test",
            username: "fixture.other.link"
          }
        })
      ).status()
    ).toBe(200)
    const before = await session(owner)
    expect(before?.verified).toBe(false)
    expect(delivery.count).toBe(0)
    // Cross the provider's default refresh age without expiring the session.
    vi.setSystemTime(verificationEpoch + 25 * 60 * 60 * 1000)

    for (const path of [
      `${verifyPath}/`,
      `${sendPath}/`,
      `${auth}/capture-verification-link`
    ]) {
      expect((await owner.get(path)).status()).toBe(404)
      expect((await owner.post(path)).status()).toBe(404)
    }
    await reply(await owner.get(sendPath), 404)
    await reply(await owner.post(verifyPath), 404)
    await reply(await send(anonymous), 401)
    await reply(await send(other), 403)
    await reply(
      await send(owner, {
        email: credentials.email,
        callbackURL: "/settings/account"
      }),
      400
    )
    await reply(
      await owner.post(sendPath, {
        data: { email: credentials.email },
        headers: { Origin: "https://foreign.example.test" }
      }),
      403
    )
    expect(delivery.count).toBe(0)
    await reply(await send(owner), 200)
    expect(delivery.count).toBe(1)
    const earlier = delivery.latestLink()
    await reply(await send(owner), 200)
    expect(delivery.count).toBe(2)
    const link = delivery.latestLink()
    await reply(await confirm(owner, { link: earlier }), 403)
    await reply(await confirm(anonymous, { link }), 401)
    await reply(await confirm(sibling, { link }), 403)
    await reply(await confirm(other, { link }), 403)
    await reply(
      await confirm(owner, {
        link,
        headers: { Origin: "https://foreign.example.test" }
      }),
      403
    )
    await reply(
      await confirm(owner, {
        link: `${link}&callbackURL=%2Fsettings%2Faccount`
      }),
      400
    )
    expect((await session(owner))?.verified).toBe(false)
    expect((await session(other))?.verified).toBe(false)
    expect(Object.is(await session(anonymous), null)).toBe(true)

    const concurrent = await Promise.all([
      confirm(owner, { link }),
      confirm(owner, { link })
    ])
    const [accepted, denied] = Array.sortWith(
      concurrent,
      (response) => response.status(),
      Order.Number
    )
    if (!denied) {
      throw new Error("Missing concurrent verification response")
    }

    await reply(accepted, 200)
    await reply(denied, 403)
    const after = await session(owner)
    expect(after?.verified).toBe(true)
    expect(
      globalThis.Boolean(before?.id) &&
        after?.id === before?.id &&
        after?.userId === before?.userId &&
        after?.updatedAt === before?.updatedAt
    ).toBe(true)
    expect((await owner.get("/settings/account")).status()).toBe(200)
    expect((await anonymous.get("/settings/account")).status()).toBe(303)
    expect((await session(other))?.verified).toBe(false)
    await reply(await send(owner), 403)
    expect(delivery.count).toBe(2)
  }))

it("rejects expired links and does not carry a pending link across sign-out", () =>
  withFixture(async (caller, delivery) => {
    const owner = await caller()
    vi.setSystemTime(verificationEpoch)
    await register(owner)
    // A browser-session cookie remains available when only the server record expires.
    expect(
      (
        await owner.post(`${auth}/sign-in/email`, {
          data: { ...credentials, rememberMe: false }
        })
      ).status()
    ).toBe(200)
    await reply(await send(owner), 200)
    const expired = delivery.latestLink()
    vi.setSystemTime(verificationEpoch + 8 * 24 * 60 * 60 * 1000)
    await reply(await confirm(owner, { link: expired }), 401)
    vi.setSystemTime(verificationEpoch + 300_000)
    await reply(await confirm(owner, { link: expired }), 403)
    vi.setSystemTime(verificationEpoch + 301_000)
    await reply(await confirm(owner, { link: expired }), 403)
    // Restoring a valid session clock proves the expired-session gate did not delete it.
    expect((await session(owner))?.verified).toBe(false)
    await reply(await send(owner), 200)
    const pending = delivery.latestLink()
    expect((await owner.post(`${auth}/sign-out`, { data: {} })).status()).toBe(
      200
    )
    await reply(await confirm(owner, { link: pending }), 401)
    expect((await owner.get("/settings/account")).status()).toBe(303)
    expect(
      (
        await owner.post(`${auth}/sign-in/email`, { data: credentials })
      ).status()
    ).toBe(200)
    await reply(await confirm(owner, { link: pending }), 403)
    expect((await session(owner))?.verified).toBe(false)
    expect(delivery.count).toBe(2)

    const reissueEpoch = verificationEpoch + 301_000
    await reply(await send(owner), 200)
    const stale = delivery.latestLink()
    vi.setSystemTime(reissueEpoch + 300_000)
    await reply(await confirm(owner, { link: stale }), 403)
    expect((await session(owner))?.verified).toBe(false)

    await reply(await send(owner), 200)
    const replacement = delivery.latestLink()
    expect(delivery.count).toBe(4)
    await reply(await confirm(owner, { link: stale }), 403)
    await reply(await confirm(owner, { link: replacement }), 200)
    expect((await session(owner))?.verified).toBe(true)
  }))

it("preserves OTP verification with link capture enabled", () =>
  withFixture(async (caller, delivery) => {
    const owner = await caller()
    await register(owner)
    await reply(await send(owner), 200)
    const pending = delivery.latestLink()
    expect((await prepareOtp(owner)).status()).toBe(200)
    await expectOtp(await confirmOtp(owner, { otp: delivery.takeOtp() }))
    await reply(await confirm(owner, { link: pending }), 403)
    expect((await session(owner))?.verified).toBe(true)
    expect(delivery.count).toBe(1)
  }))

async function forward(
  marker: string,
  request: (headers: globalThis.Record<string, string>) => Promise<APIResponse>
) {
  const arrival = Promise.withResolvers<undefined>()
  forwarded.set(marker, () => {
    arrival.resolve(undefined)
  })
  try {
    const response = request({ [overlapHeader]: marker })
    await Promise.race([
      arrival.promise,
      response.then(() => {
        throw new Error("Overlap request was not observed at ingress")
      })
    ])
    return { response }
  } finally {
    forwarded.delete(marker)
  }
}

it.each([
  { competitor: "OTP", first: "link", status: 200 },
  { competitor: "OTP", first: "competitor", status: 403 },
  { competitor: "sign-out", first: "link", status: 200 },
  { competitor: "sign-out", first: "competitor", status: 401 }
] as const)(
  "orders $competitor and link confirmation with $first request forwarded first",
  ({ competitor, first, status }) => {
    const captured = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    return withFixture(
      async (caller, delivery) => {
        const owner = await caller()
        await register(owner)
        const prepared =
          competitor === "OTP" ? await prepareOtp(owner) : undefined
        expect(prepared?.status()).toBe(competitor === "OTP" ? 200 : undefined)
        const sending = send(owner)
        try {
          await Promise.race([
            captured.promise,
            sending.then(() => {
              throw new Error("Delivery did not enter overlap latch")
            })
          ])
          // Delivery owns the fixture gate. Forward both real requests before
          // releasing it, with their order witnessed at the HTTP adaptor.
          const link = (headers: globalThis.Record<string, string>) =>
            confirm(owner, { link: delivery.latestLink(), headers })
          const other = (headers: globalThis.Record<string, string>) =>
            competitor === "OTP"
              ? confirmOtp(owner, { otp: delivery.takeOtp(), headers })
              : owner.post(signOutPath, { data: {}, headers })
          const pair =
            first === "link"
              ? ([link, other] as const)
              : ([other, link] as const)
          const a = await forward("first", pair[0])
          const b = await forward("second", pair[1])
          release.resolve(undefined)
          await reply(await sending, 200)
          const [left, right] = await Promise.all([a.response, b.response])
          const [linkResult, otherResult] =
            first === "link" ? [left, right] : [right, left]
          await reply(linkResult, status)
          const checkSignedOut = async () => {
            expect(otherResult.status()).toBe(200)
            expect((await owner.get("/settings/account")).status()).toBe(303)
            expect(
              (
                await owner.post(`${auth}/sign-in/email`, { data: credentials })
              ).status()
            ).toBe(200)
          }
          if (competitor === "OTP") await expectOtp(otherResult)
          else await checkSignedOut()
          expect((await session(owner))?.verified).toBe(
            competitor === "OTP" || first === "link"
          )
          expect(delivery.count).toBe(1)
        } finally {
          release.resolve(undefined)
        }
      },
      "enabled",
      () => {
        captured.resolve(undefined)
        return release.promise
      }
    )
  }
)

it("returns a generic failure without logging rejected private delivery", async () => {
  const spies = Array.map(
    ["error", "warn", "log", "info", "debug"] as const,
    (method) => vi.spyOn(console, method).mockImplementation(() => {})
  )
  try {
    await withFixture(async (caller, delivery) => {
      const owner = await caller()
      await register(owner)
      await reply(await send(owner), 500)
      expect((await session(owner))?.verified).toBe(false)
      expect(delivery.count).toBe(0)
    }, "capture-fails")
  } finally {
    const logged = Array.some(spies, (spy) =>
      Array.isReadonlyArrayNonEmpty(spy.mock.calls)
    )
    spies.forEach((spy) => {
      spy.mockRestore()
    })
    expect.soft(logged).toBe(false)
  }
})
