import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Array, Effect, Fiber, Redacted } from "effect"
import { expect, test } from "vitest"
import { RequestPasswordResetOtp, requestPasswordResetOtpLayer } from "../src"

const email = "recovery@example.test"
const unknownEmail = "unregistered@example.test"
const path = "/api/auth/email-otp/request-password-reset"

type Reply = (init: RequestInit | undefined) => Response | Promise<Response>
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    Response.json(body, { status })

function fixture(reply: Reply) {
  const seen: { path: string; init?: RequestInit | undefined }[] = []
  const client = createAuthClient({
    baseURL: "https://auth.example.test",
    plugins: [emailOTPClient()],
    fetchOptions: {
      retry: 1,
      async customFetchImpl(input, init) {
        const url = new URL(
          input instanceof globalThis.Request ? input.url : input
        )
        seen.push({ path: url.pathname + url.search, init })
        return reply(init)
      }
    }
  })
  const command = (address: string) =>
    RequestPasswordResetOtp.make({ email: Redacted.make(address) }).effect.pipe(
      Effect.provide(requestPasswordResetOtpLayer(client))
    )
  return {
    command,
    run: (address: string) => Effect.runPromise(command(address)),
    check(...addresses: string[]) {
      expect(
        Array.map(seen, (request) => [request.path, request.init?.method])
      ).toStrictEqual(Array.map(addresses, () => [path, "POST"]))
      for (const [index, request] of seen.entries()) {
        expect(request.init?.redirect).toBe("error")
        expect(request.init?.cache).toBe("no-store")
        expect(request.init?.signal).toBeInstanceOf(AbortSignal)
        const body = request.init?.body
        if (typeof body !== "string")
          throw new TypeError("Expected fixture JSON")
        const parsed: unknown = JSON.parse(body)
        expect(parsed).toStrictEqual({ email: addresses[index] })
      }
    }
  }
}

test("the same generic acknowledgement is forwarded for both synthetic addresses", async () => {
  const f = fixture(json({ success: true }))
  expect(await f.run(` ${email.toUpperCase()} `)).toBe("acknowledged")
  expect(await f.run(unknownEmail)).toBe("acknowledged")
  f.check(email, unknownEmail)
})

test("blank input sends no request", async () => {
  const f = fixture(json({ success: true }))
  expect(await f.run(" \t")).toBe("unconfirmed")
  f.check()
})

test.each([
  ["negative acknowledgement", json({ success: false })],
  ["wrong acknowledgement", json({ status: true })],
  ["empty response", () => new Response("")],
  ["provider failure", json({ message: "synthetic provider detail" }, 503)],
  ["HTTP redirect", () => Response.redirect("https://auth.example.test/")],
  ["redirect envelope", json({ success: true, redirect: true, url: "/" })],
  [
    "transport exception",
    () => Promise.reject(new Error("synthetic transport detail"))
  ]
] as const)(
  "%s yields only unconfirmed and does not retry",
  async (_, reply) => {
    const f = fixture(reply)
    expect(await f.run(email)).toBe("unconfirmed")
    f.check(email)
  }
)

test("interrupting a pending request aborts the transport without a retry", async () => {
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
  // Do not wait for transport entry if the command itself cannot start.
  const signal = await Promise.race([
    started.promise,
    Effect.runPromise(Fiber.await(pending)).then(() => {
      throw new Error("Fixture command finished before transport entry")
    })
  ])

  await Effect.runPromise(Fiber.interrupt(pending))

  expect(signal.aborted).toBe(true)
  f.check(email)
})
