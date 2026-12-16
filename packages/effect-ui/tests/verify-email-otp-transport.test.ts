import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Array, Cause, Effect, Exit, Redacted } from "effect"
import { expect, test, vi } from "vitest"

import {
  SendVerificationOtp,
  VerifyEmailOtp,
  sendVerificationOtpLayer,
  verifyEmailOtpLayer
} from "../src"

const email = "Synthetic@Example.test"
const code = "012345"
const user = { id: "synthetic-user", email, emailVerified: false }
const session = { id: "synthetic-session", userId: user.id }
const before = { user, session }
const verified = { user: { ...user, emailVerified: true }, session }
const read = "/get-session?disableCookieCache=true&disableRefresh=true"
const sendPath = "/email-otp/send-verification-otp"
const verifyPath = "/email-otp/verify-email"

type Reply = () => Response | Promise<Response>

const json =
  (data: unknown, status = 200): Reply =>
  () =>
    Response.json(data, { status })

const unavailable = json({ message: "synthetic provider error" }, 503)

function fixture(...replies: Reply[]) {
  const requests: { path: string; init?: RequestInit | undefined }[] = []
  const auth = createAuthClient({
    baseURL: "https://auth.example.test",
    plugins: [emailOTPClient()],
    fetchOptions: {
      retry: 1,
      async customFetchImpl(input, init) {
        const url = new URL(
          input instanceof globalThis.Request ? input.url : input
        )
        requests.push({ path: url.pathname + url.search, init })
        const reply = replies[requests.length - 1]
        if (!reply) throw new Error("Unexpected synthetic request")
        return reply()
      }
    }
  })
  const verify = () => {
    const command = VerifyEmailOtp.make({ code: Redacted.make(code) })
    expect(JSON.stringify(command)).not.toContain(code)
    return command
  }
  const sendBody = JSON.stringify({ email, type: "email-verification" })
  const verifyBody = JSON.stringify({ email, otp: code })
  const payloads = new Map([
    [`/api/auth${sendPath}`, sendBody],
    [`/api/auth${verifyPath}`, verifyBody]
  ])
  const verification = verifyEmailOtpLayer(auth)
  return {
    auth,
    requests,
    send: () =>
      SendVerificationOtp.make().effect.pipe(
        Effect.provide(sendVerificationOtpLayer(auth))
      ),
    verify: () => verify().effect.pipe(Effect.provide(verification)),
    check(...paths: string[]) {
      const actual = Array.map(requests, ({ path, init }) => [
        path,
        init?.method
      ])
      const expected = Array.map(paths, (path) => [
        `/api/auth${path}`,
        path === read ? "GET" : "POST"
      ])
      expect(actual).toStrictEqual(expected)
      for (const { path, init } of requests) {
        expect(init?.redirect).toBe("error")
        expect(init?.cache).toBe("no-store")
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        expect(init?.body ?? undefined).toBe(payloads.get(path))
      }
    }
  }
}

test.each([
  ["positive acknowledgement", json({ success: true }), "acknowledged"],
  ["negative acknowledgement", json({ success: false }), "unconfirmed"],
  ["provider failure", unavailable, "unconfirmed"]
] as const)("send: %s does not imply delivery", async (_, reply, outcome) => {
  const f = fixture(json(before), reply)
  expect(await Effect.runPromise(f.send())).toBe(outcome)
  f.check(read, sendPath)
})

test.each([
  ["anonymous", json(null)],
  ["missing body", () => new Response("")],
  ["read error", unavailable],
  ["missing session ID", json({ ...before, session: { userId: user.id } })],
  [
    "empty user ID",
    json({ session: { ...session, userId: "" }, user: { ...user, id: "" } })
  ],
  [
    "wrong session owner",
    json({ ...before, session: { ...session, userId: "another-user" } })
  ],
  ["blank address", json({ session, user: { ...user, email: " " } })]
] as const)("neither command writes for %s", async (_, reply) => {
  const f = fixture(reply, reply)
  expect(await Effect.runPromise(f.send())).toBe("unconfirmed")
  expect(await Effect.runPromise(f.verify())).toBe("unconfirmed")
  f.check(read, read)
})

test.each([
  ["stripped acknowledgement", { status: true }],
  [
    "vanilla acknowledgement",
    { status: true, token: null, user: verified.user }
  ]
] as const)(
  "verify: %s confirms the same session without notifying provider listeners",
  async (_, ack) => {
    vi.useFakeTimers()
    try {
      const f = fixture(json(before), json(ack), json(verified))
      const notified = vi.fn<() => void>()
      f.auth.$store.listen("$sessionSignal", notified)
      expect(await Effect.runPromise(f.verify())).toBe("verified")
      await vi.runOnlyPendingTimersAsync()
      expect(notified).toHaveBeenCalledTimes(1)
      f.check(read, verifyPath, read)
    } finally {
      vi.useRealTimers()
    }
  }
)

test.each([
  ["missing status", json({}), false],
  ["negative status", json({ status: false }), false],
  ["provider failure", unavailable, false],
  [
    "provider redirect directive",
    json({ status: true, redirect: true, url: "/" }),
    false
  ],
  ["signed out", json(null), true],
  [
    "replacement session",
    json({ ...verified, session: { ...session, id: "other-session" } }),
    true
  ],
  [
    "replacement user",
    json({
      session: { ...session, userId: "other-user" },
      user: { ...verified.user, id: "other-user" }
    }),
    true
  ],
  [
    "different address",
    json({ session, user: { ...verified.user, email: "other@example.test" } }),
    true
  ],
  ["not yet verified", json(before), true],
  ["confirmation read error", unavailable, true]
] as const)("verify: unconfirmed after %s", async (_, reply, afterWrite) => {
  const f = afterWrite
    ? fixture(json(before), json({ status: true }), reply)
    : fixture(json(before), reply)
  expect(await Effect.runPromise(f.verify())).toBe("unconfirmed")
  f.check(read, verifyPath, ...(afterWrite ? [read] : []))
})

test.each(["read", "verify"] as const)(
  "aborting the %s blocks the next request",
  async (stage) => {
    const started = Promise.withResolvers<true>()
    const release = Promise.withResolvers<Response>()
    const pending = () => {
      started.resolve(true)
      return release.promise
    }
    const f =
      stage === "read" ? fixture(pending) : fixture(json(before), pending)
    const controller = new AbortController()
    const signal = controller.signal

    const result = Effect.runPromiseExit(f.verify(), { signal })
    await started.promise

    controller.abort()

    const exit = await result
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(
      true
    )
    expect(f.requests.at(-1)?.init?.signal?.aborted).toBe(true)
    const reply = stage === "read" ? before : { status: true }
    release.resolve(Response.json(reply))
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    f.check(...(stage === "read" ? [read] : [read, verifyPath]))
  }
)
