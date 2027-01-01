import { createAuthClient } from "better-auth/client"
import { phoneNumberClient } from "better-auth/client/plugins"
import { Effect, Redacted } from "effect"
import { expect, test } from "vitest"

import {
  SendPhoneNumberOtp,
  VerifyPhoneNumberOtp,
  sendPhoneNumberOtpLayer,
  verifyPhoneNumberOtpLayer
} from "../src"

const phoneNumber = "+12025550123"
const code = "012345"
const token = "synthetic-session-marker"
const user = { id: "local-user", phoneNumber, phoneNumberVerified: true }
const verified = { status: true, user, token }
const session = { id: "local-session", userId: user.id, token }
const read = "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"

function receiver(...responses: Response[]) {
  const requests: { path: string; body: unknown }[] = []
  const client = createAuthClient({
    baseURL: "https://auth.example.test",
    plugins: [phoneNumberClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const url = new URL(input instanceof Request ? input.url : input)
        requests.push({
          path: url.pathname + url.search,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null
        })
        const response = responses.shift()
        if (!response) {
          return Promise.reject(new Error("Unexpected request"))
        }
        return Promise.resolve(response)
      }
    }
  })
  return {
    requests,
    send() {
      const command = SendPhoneNumberOtp.make({
        phoneNumber: Redacted.make(phoneNumber)
      })
      expect(JSON.stringify(command)).not.toContain(phoneNumber)
      return Effect.runPromise(
        command.effect.pipe(Effect.provide(sendPhoneNumberOtpLayer(client)))
      )
    },
    verify(intent: "verify" | "sign-in") {
      const command = VerifyPhoneNumberOtp.make({
        intent,
        phoneNumber: Redacted.make(phoneNumber),
        code: Redacted.make(code)
      })
      expect(JSON.stringify(command)).not.toContain(code)
      expect(JSON.stringify(command)).not.toContain(phoneNumber)
      return Effect.runPromise(
        command.effect.pipe(Effect.provide(verifyPhoneNumberOtpLayer(client)))
      )
    }
  }
}

test("send acknowledges a request, not delivery", async () => {
  const local = receiver(Response.json({ message: "code sent" }))
  expect(await local.send()).toBe("acknowledged")
  expect(local.requests).toStrictEqual([
    { path: "/api/auth/phone-number/send-otp", body: { phoneNumber } }
  ])
})

test("malformed success replies do not acknowledge a send or verify a code", async () => {
  const local = receiver(
    Response.json(null),
    Response.json({ ...verified, status: "true" }),
    Response.json({ ...verified, user: null })
  )
  expect(await local.send()).toBe("unavailable")
  expect(await local.verify("sign-in")).toBe("unavailable")
  expect(await local.verify("sign-in")).toBe("unavailable")
  expect(local.requests).toHaveLength(3)
})

test("missing provider stays unavailable", async () => {
  const local = receiver(
    Response.json({}, { status: 404 }),
    Response.json({}, { status: 404 })
  )
  expect(await local.send()).toBe("unavailable")
  expect(await local.verify("sign-in")).toBe("unavailable")
})

test("verification alone requests no session and claims no account creation", async () => {
  const local = receiver(Response.json({ ...verified, token: null }))
  expect(await local.verify("verify")).toBe("verified")
  expect(local.requests).toStrictEqual([
    {
      path: "/api/auth/phone-number/verify",
      body: { phoneNumber, code, disableSession: true }
    }
  ])
})

test("invalid code is rejected without a session read", async () => {
  const local = receiver(
    Response.json({ code: "INVALID_OTP", message: code }, { status: 400 })
  )
  expect(await local.verify("sign-in")).toBe("rejected")
  expect(local.requests).toHaveLength(1)
})

test.each([
  ["matching session", { user, session }, "signed-in"],
  ["no session", null, "unavailable"],
  [
    "missing session ID",
    { user, session: { ...session, id: null } },
    "unavailable"
  ],
  [
    "other owner",
    { user, session: { ...session, userId: "other" } },
    "unavailable"
  ],
  [
    "previous session",
    { user, session: { ...session, token: "previous" } },
    "unavailable"
  ],
  [
    "other phone",
    { user: { ...user, phoneNumber: "+12025550124" }, session },
    "unavailable"
  ],
  [
    "unverified identity",
    { user: { ...user, phoneNumberVerified: false }, session },
    "unavailable"
  ]
] as const)(
  "sign-in confirms only the freshly issued session: %s",
  async (_, current, outcome) => {
    const local = receiver(Response.json(verified), Response.json(current))
    expect(await local.verify("sign-in")).toBe(outcome)
    expect(local.requests).toStrictEqual([
      {
        path: "/api/auth/phone-number/verify",
        body: { phoneNumber, code, disableSession: false }
      },
      { path: read, body: null }
    ])
  }
)
