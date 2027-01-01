import { createAuthClient } from "better-auth/client"
import { Array, Effect, Exit, Fiber, Redacted } from "effect"
import { expect, test, vi } from "vitest"
import { ResetPassword, resetPasswordLayer } from "../src"

const token = " \tsynthetic-token+/%?&=#é\n"
const newPassword = " \tSynthetic e\u0301 password\n"
const endpoint = "https://auth.example.test/api/auth/reset-password"

type Reply = (init: RequestInit | undefined) => Response | Promise<Response>
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    Response.json(body, { status })

function fixture(reply: Reply) {
  const seen: { url: string; init: RequestInit | undefined }[] = []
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
  const layer = resetPasswordLayer(client)
  const command = ({
    opaqueToken = token,
    password = newPassword
  }: Readonly<{
    opaqueToken?: string
    password?: string
  }> = {}) => {
    const args = {
      token: Redacted.make(opaqueToken),
      newPassword: Redacted.make(password)
    }
    return ResetPassword.make(args).effect.pipe(Effect.provide(layer))
  }
  return {
    command,
    run: (input: Readonly<{ opaqueToken?: string; password?: string }> = {}) =>
      Effect.runPromise(command(input)),
    checkNoRequests() {
      expect(seen).toStrictEqual([])
    },
    checkRequest(password = newPassword) {
      expect(
        Array.map(seen, ({ url, init }) => [url, init?.method])
      ).toStrictEqual([[endpoint, "POST"]])
      const init = seen[0]?.init
      expect(init?.redirect).toBe("error")
      expect(init?.cache).toBe("no-store")
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      expect(new Headers(init?.headers).get("content-type")).toBe(
        "application/json"
      )
      const body = init?.body
      if (typeof body !== "string") throw new TypeError("Expected fixture JSON")
      expect(JSON.parse(body)).toStrictEqual({ token, newPassword: password })
    }
  }
}

test("passes the exact opaque token and password only in JSON", async () => {
  const f = fixture(json({ status: true, message: "synthetic detail" }))
  expect(await f.run()).toBe("reset")
  f.checkRequest()
})

test("leaves whitespace-only passwords to provider policy", async () => {
  const password = " \t\n"
  const f = fixture(json({ status: true }))
  expect(await f.run({ password })).toBe("reset")
  f.checkRequest(password)
})

test.each([
  ["empty token", "", newPassword],
  ["blank token", " \t\n", newPassword],
  ["empty password", token, ""]
])("%s returns unconfirmed without transport", async (_, value, password) => {
  const f = fixture(json({ status: true }))
  expect(await f.run({ opaqueToken: value, password })).toBe("unconfirmed")
  f.checkNoRequests()
})

test.each([
  ["negative status", json({ status: false })],
  ["truthy string status", json({ status: "true" })],
  ["truthy numeric status", json({ status: 1 })],
  ["OTP outcome", json({ success: true })],
  ["null body", json(null)],
  ["present action", json({ status: true, action: null })],
  ["present error", json({ status: true, error: null })],
  ["present redirect", json({ status: true, redirect: false })],
  ["present URL", json({ status: true, url: "" })],
  ["empty response", () => new Response(null, { status: 204 })],
  ["malformed JSON", () => new Response("{")],
  ["provider rejection", json({ status: true }, 503)],
  ["HTTP redirect", () => Response.redirect("https://auth.example.test/")],
  [
    "already-followed response",
    () =>
      Object.defineProperty(Response.json({ status: true }), "redirected", {
        value: true
      })
  ],
  [
    "opaque redirect response",
    () =>
      Object.defineProperty(Response.json({ status: true }), "type", {
        value: "opaqueredirect"
      })
  ],
  ["transport failure", () => Promise.reject(new Error("synthetic detail"))]
] as const)("%s returns unconfirmed without retrying", async (_, reply) => {
  const f = fixture(reply)
  expect(await f.run()).toBe("unconfirmed")
  f.checkRequest()
})

test("vetoes the client redirect hook before navigation", async () => {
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
    expect(await f.run()).toBe("unconfirmed")
    expect(navigate).not.toHaveBeenCalled()
    f.checkRequest()
  } finally {
    vi.unstubAllGlobals()
  }
})

test("keeps the token and new password redacted in the command", () => {
  const args = {
    token: Redacted.make(token),
    newPassword: Redacted.make(newPassword)
  }
  const serialized = JSON.stringify(ResetPassword.make(args))
  expect(serialized).not.toContain("synthetic-token")
  expect(serialized).not.toContain("Synthetic")
})

test("aborts transport without confirming or retrying", async () => {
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
        { once: true }
      )
      started.resolve(signal)
    })
  })
  const pending = Effect.runFork(f.command())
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
  f.checkRequest()
})
