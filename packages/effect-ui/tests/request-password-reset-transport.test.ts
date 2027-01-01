import { createAuthClient } from "better-auth/client"
import { Array, Effect, Exit, Fiber, Redacted } from "effect"
import { expect, test, vi } from "vitest"
import { RequestPasswordReset, requestPasswordResetLayer } from "../src"

const email = "recovery@example.test"
const otherEmail = "unregistered@example.test"
const redirectTo = "/auth/reset-password"
const path = "/api/auth/request-password-reset"

type Reply = (init: RequestInit | undefined) => Response | Promise<Response>
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    Response.json(body, { status })

function fixture(reply: Reply, config?: { redirectTo: string }) {
  const seen: { url: string; init?: RequestInit | undefined }[] = []
  const client = createAuthClient({
    baseURL: "https://auth.example.test",
    fetchOptions: {
      retry: 1,
      async customFetchImpl(input, init) {
        const url =
          input instanceof globalThis.Request
            ? input.url
            : globalThis.String(input)
        seen.push({ url, init })
        return reply(init)
      }
    }
  })
  const layer = requestPasswordResetLayer(client, config ?? { redirectTo })
  const command = (address: string) => {
    const args = { email: Redacted.make(address), redirectTo: "/ignored" }
    return RequestPasswordReset.make(args).effect.pipe(Effect.provide(layer))
  }
  return {
    command,
    run: (address: string) => Effect.runPromise(command(address)),
    check(...addresses: string[]) {
      expect(
        Array.map(seen, ({ url, init }) => [url, init?.method])
      ).toStrictEqual(
        Array.map(addresses, () => [`https://auth.example.test${path}`, "POST"])
      )
      for (const [index, { init }] of seen.entries()) {
        expect(init?.redirect).toBe("error")
        expect(init?.cache).toBe("no-store")
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        const body = init?.body
        if (typeof body !== "string")
          throw new TypeError("Expected fixture JSON")
        const parsed: unknown = JSON.parse(body)
        expect(parsed).toStrictEqual({ email: addresses[index], redirectTo })
      }
    }
  }
}

test("only sends the normalized address and fixed pathname, with generic acknowledgement", async () => {
  const config = { redirectTo }
  const f = fixture(json({ status: true, message: "synthetic detail" }), config)
  config.redirectTo = "/changed"
  expect(await f.run(` \t${email.toUpperCase()} `)).toBe("acknowledged")
  expect(await f.run(otherEmail)).toBe("acknowledged")
  f.check(email, otherEmail)
})

test.each([" \t", "not-an-email", "a b@example.test", "a@example"])(
  "invalid address %j sends no request",
  async (address) => {
    const f = fixture(json({ status: true }))
    expect(await f.run(address)).toBe("unconfirmed")
    f.check()
  }
)

test.each([
  "",
  "/",
  "auth/reset",
  "https://auth.example.test/reset",
  "//auth.example.test/reset",
  "/auth//reset",
  "/auth/reset/",
  "/auth/../reset",
  "/auth/./reset",
  globalThis.String.raw`/auth\reset`,
  "/auth/%72eset",
  "/auth/reset?welcome",
  "/auth/reset#welcome",
  "/auth/réset",
  "/auth/re set",
  "/auth/reset\n"
])("invalid pathname %j sends no request", async (pathname) => {
  const f = fixture(json({ status: true }), { redirectTo: pathname })
  expect(await f.run(email)).toBe("unconfirmed")
  f.check()
})

test.each([
  ["negative acknowledgement", json({ status: false })],
  ["truthy acknowledgement", json({ status: "true" })],
  ["OTP acknowledgement", json({ success: true })],
  ["JSON action", json({ status: true, action: "synthetic action" })],
  ["JSON error", json({ status: true, error: "synthetic error" })],
  ["empty response", () => new Response("")],
  ["malformed response", () => new Response("{")],
  [
    "provider rejection",
    json({ status: true, message: "synthetic detail" }, 503)
  ],
  ["HTTP redirect", () => Response.redirect("https://auth.example.test/")],
  [
    "already-followed response",
    () =>
      Object.defineProperty(Response.json({ status: true }), "redirected", {
        value: true
      })
  ],
  ["transport error", () => Promise.reject(new Error("synthetic detail"))]
] as const)(
  "%s returns only unconfirmed and makes one request",
  async (_, reply) => {
    const f = fixture(reply)
    expect(await f.run(email)).toBe("unconfirmed")
    f.check(email)
  }
)

test("rejects a redirect envelope before Better Auth can navigate", async () => {
  const navigate = vi.fn<(destination: string) => void>()
  const location = {
    get href() {
      return "/"
    },
    set href(destination: string) {
      navigate(destination)
    }
  }
  vi.stubGlobal("window", { location })
  try {
    const f = fixture(json({ status: true, redirect: true, url: "/other" }))
    expect(await f.run(email)).toBe("unconfirmed")
    expect(navigate).not.toHaveBeenCalled()
    f.check(email)
  } finally {
    vi.unstubAllGlobals()
  }
})

test("keeps the command address redacted", () => {
  const command = RequestPasswordReset.make({ email: Redacted.make(email) })
  expect(JSON.stringify(command)).not.toContain(email)
})

test("interruption aborts the transport without acknowledging or retrying", async () => {
  const started = Promise.withResolvers<AbortSignal>()
  const f = fixture((init) => {
    const signal = init?.signal
    if (!signal) throw new Error("Expected a fixture AbortSignal")
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          reject(new Error("synthetic abort"))
        },
        {
          once: true
        }
      )
      started.resolve(signal)
    })
  })
  const pending = Effect.runFork(f.command(email))
  const signal = await Promise.race([
    started.promise,
    Effect.runPromise(Fiber.await(pending)).then(() => {
      throw new Error("Fixture command finished before transport entry")
    })
  ])

  await Effect.runPromise(Fiber.interrupt(pending))

  expect(signal.aborted).toBe(true)
  const exit = await Effect.runPromise(Fiber.await(pending))
  expect(Exit.isFailure(exit)).toBe(true)
  f.check(email)
})
