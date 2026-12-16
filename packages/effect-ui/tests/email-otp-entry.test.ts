import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { emailOTP } from "better-auth/plugins"
import { Array, Effect, Redacted } from "effect"
import { expect, test } from "vitest"
import {
  RequestEntryEmailOtp,
  SignInEmailOtp,
  VerifySignUpEmailOtp,
  requestEntryEmailOtpLayer,
  signInEmailOtpLayer,
  verifySignUpEmailOtpLayer
} from "../src/email-otp-entry"

const baseURL = "https://otp.example.test"
const address = "fixture@example.test"
const email = Redacted.make(address)
const user = { id: "fixture-user", email: address, emailVerified: true }
const session = {
  id: "fixture-session",
  userId: user.id,
  token: "fixture-token"
}
const read = "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"

function fixture(handler: (request: Request) => Promise<Response> | Response) {
  const paths: string[] = []
  const client = createAuthClient({
    baseURL,
    plugins: [emailOTPClient()],
    fetchOptions: {
      async customFetchImpl(input, init) {
        const request = new globalThis.Request(input, init)
        const url = new URL(request.url)
        paths.push(url.pathname + url.search)
        return handler(request)
      }
    }
  })
  return {
    paths,
    client,
    request: (purpose: "sign-in" | "email-verification") =>
      Effect.runPromise(
        RequestEntryEmailOtp.make({ email, purpose }).effect.pipe(
          Effect.provide(requestEntryEmailOtpLayer(client))
        )
      ),
    signIn: (otp: string) =>
      Effect.runPromise(
        SignInEmailOtp.make({ email, code: Redacted.make(otp) }).effect.pipe(
          Effect.provide(signInEmailOtpLayer(client))
        )
      ),
    verify: (otp: string) =>
      Effect.runPromise(
        VerifySignUpEmailOtp.make({
          email,
          code: Redacted.make(otp)
        }).effect.pipe(Effect.provide(verifySignUpEmailOtpLayer(client)))
      )
  }
}

test.each([
  null,
  { user, session: { ...session, token: "stale" } },
  { user, session: { ...session, userId: "other" } },
  { user: { ...user, email: "other@example.test" }, session }
])("sign-in rejects missing or unrelated session %#", async (current) => {
  const f = fixture((request) =>
    Response.json(
      request.method === "GET" ? current : { user, token: session.token }
    )
  )
  expect(await f.signIn("123456")).toBe("unconfirmed")
  expect(f.paths).toStrictEqual(["/api/auth/sign-in/email-otp", read])
})

test.each([() => Response.json({ user, session }), () => new Response("")])(
  "pre-session verification requires explicit anonymous session %#",
  async (reply) => {
    const f = fixture(reply)
    expect(await f.verify("123456")).toBe("unconfirmed")
    expect(await f.request("email-verification")).toBe("unconfirmed")
    expect(f.paths).toStrictEqual([read, read])
  }
)

test("pre-session verification rejects wrong verified account", async () => {
  const f = fixture((request) =>
    Response.json(
      request.method === "GET"
        ? null
        : {
            status: true,
            token: null,
            user: { ...user, email: "other@example.test" }
          }
    )
  )
  expect(await f.verify("123456")).toBe("unconfirmed")
})

test("a challenge directive is not an authenticated session", async () => {
  const f = fixture(() =>
    Response.json({ user, token: session.token, twoFactorRedirect: true })
  )
  expect(await f.signIn("123456")).toBe("unconfirmed")
  expect(f.paths).toStrictEqual(["/api/auth/sign-in/email-otp"])
})

test("command diagnostics redact the address and code", () => {
  const code = Redacted.make("012345")
  for (const command of [
    RequestEntryEmailOtp.make({ email, purpose: "sign-in" }),
    SignInEmailOtp.make({ email, code }),
    VerifySignUpEmailOtp.make({ email, code })
  ]) {
    expect(JSON.stringify(command)).not.toMatch(/fixture@example\.test|012345/u)
  }
})

function provider(disableSignUp: boolean) {
  const receiver = new Map<string, string>()
  const auth = betterAuth({
    baseURL,
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: []
    }),
    secret: crypto.randomUUID() + crypto.randomUUID(),
    logger: { disabled: true },
    emailAndPassword: { enabled: true, requireEmailVerification: true },
    plugins: [
      emailOTP({
        disableSignUp,
        sendVerificationOTP({ type, otp }) {
          receiver.set(type, otp)
          return Promise.resolve()
        }
      })
    ]
  })
  let cookie = ""
  const f = fixture(async (request) => {
    request.headers.set("origin", baseURL)
    if (cookie) request.headers.set("cookie", cookie)
    const response = await auth.handler(request)
    const headers = response.headers.getSetCookie()
    if (headers.length > 0)
      cookie = Array.map(headers, (h) => h.split(";", 1)[0]).join("; ")
    return response
  })
  return { ...f, receiver }
}

test.each([true, false])(
  "provider owns unknown-account creation: disableSignUp=%s",
  async (disabled) => {
    const f = provider(disabled)
    expect(await f.request("sign-in")).toBe("acknowledged")
    expect(f.receiver.has("sign-in")).toBe(!disabled)
    expect(await f.signIn(f.receiver.get("sign-in") ?? "000000")).toBe(
      disabled ? "unconfirmed" : "signedIn"
    )
  }
)

test("registered but anonymous user verifies without claiming a session", async () => {
  const f = provider(true)
  const result = await f.client.signUp.email({
    email: address,
    password: crypto.randomUUID(),
    name: "Fixture"
  })
  expect(result.error).toBeNull()
  expect(await f.request("email-verification")).toBe("acknowledged")
  expect(await f.verify(f.receiver.get("email-verification") ?? "")).toBe(
    "verified"
  )
  expect((await f.client.getSession()).data).toBeNull()
  expect(await f.request("sign-in")).toBe("acknowledged")
  expect(await f.signIn(f.receiver.get("sign-in") ?? "")).toBe("signedIn")
})
