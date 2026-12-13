import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Array, Effect, Fiber, Redacted } from "effect"
import { expect, test, vi } from "vitest"
import { ResetPasswordOtp, resetPasswordOtpLayer } from "../src"

const email = "reset@example.test"
const code = "012345"
const password = " synthetic new password "
const defaultInput = { email, code, password }
const body = { email, otp: code, password }

type Reply = (init: RequestInit | undefined) => Response | Promise<Response>
const json =
  (payload: unknown, status = 200): Reply =>
  () =>
    Response.json(payload, { status })

function fixture(reply: Reply) {
  const seen: { path: string; init?: RequestInit | undefined }[] = []
  const client = createAuthClient({
    baseURL: "https://auth.example.test",
    plugins: [emailOTPClient()],
    fetchOptions: {
      retry: 1,
      customFetchImpl(input, init) {
        const url = new URL(
          input instanceof globalThis.Request ? input.url : input
        )
        seen.push({ path: url.pathname + url.search, init })
        return Promise.resolve(reply(init))
      }
    }
  })
  const command = (input = defaultInput) =>
    ResetPasswordOtp.make({
      email: Redacted.make(input.email),
      code: Redacted.make(input.code),
      password: Redacted.make(input.password)
    }).effect.pipe(Effect.provide(resetPasswordOtpLayer(client)))
  return {
    command,
    run: (input = defaultInput) => Effect.runPromise(command(input)),
    check(sent: boolean) {
      expect(
        Array.map(seen, (request) => [request.path, request.init?.method])
      ).toStrictEqual(
        sent ? [["/api/auth/email-otp/reset-password", "POST"]] : []
      )
      for (const { init } of seen) {
        expect(init?.redirect).toBe("error")
        expect(init?.cache).toBe("no-store")
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        const record = init?.body
        if (typeof record !== "string")
          throw new TypeError("Expected fixture JSON")
        const parsed: unknown = JSON.parse(record)
        expect(parsed).toStrictEqual(body)
      }
    }
  }
}

test("reset submits the three provider fields and preserves OTP and password verbatim", async () => {
  const f = fixture(json({ success: true }))
  expect(
    await f.run({ email: ` ${email.toUpperCase()} `, code, password })
  ).toBe("reset")
  f.check(true)
})

test.each(["email", "code", "password"] as const)(
  "missing %s makes no request",
  async (field) => {
    const f = fixture(json({ success: true }))
    expect(await f.run({ email, code, password, [field]: "" })).toBe(
      "unconfirmed"
    )
    f.check(false)
  }
)

test.each([
  ["negative acknowledgement", json({ success: false })],
  ["wrong acknowledgement", json({ success: "true" })],
  ["empty response", () => new Response("")],
  [
    "provider failure",
    json({ success: true, message: "synthetic detail" }, 400)
  ],
  ["HTTP redirect", () => Response.redirect("https://auth.example.test/")],
  [
    "transport exception",
    () => Promise.reject(new Error("synthetic transport detail"))
  ]
] as const)(
  "%s yields only unconfirmed and does not retry or sign in",
  async (_, reply) => {
    const f = fixture(reply)
    expect(await f.run()).toBe("unconfirmed")
    f.check(true)
  }
)

test("redirect envelope is rejected before the real client plugin can navigate", async () => {
  const f = fixture(
    json({ success: true, redirect: true, url: "/auth/sign-in" })
  )
  const initialURL = "https://auth.example.test/recover"
  let currentURL = initialURL
  let navigationAttempts = 0
  vi.stubGlobal("window", {
    location: {
      get href() {
        return currentURL
      },
      set href(url: string) {
        navigationAttempts += 1
        currentURL = url
      }
    }
  })
  try {
    expect(await f.run()).toBe("unconfirmed")
    expect(currentURL).toBe(initialURL)
    expect(navigationAttempts).toBe(0)
    f.check(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

test("interrupting a pending reset aborts transport without retry", async () => {
  const entered = Promise.withResolvers<AbortSignal>()
  const f = fixture((init) => {
    const signal = init?.signal
    if (!signal) throw new Error("Expected a fixture AbortSignal")
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          reject(new Error("synthetic abort"))
        },
        { once: true }
      )
      entered.resolve(signal)
    })
  })
  const pending = Effect.runFork(f.command())
  const signal = await Promise.race([
    entered.promise,
    Effect.runPromise(Fiber.await(pending)).then(() => {
      throw new Error("Fixture command finished before transport entry")
    })
  ])

  await Effect.runPromise(Fiber.interrupt(pending))

  expect(signal.aborted).toBe(true)
  f.check(true)
})
