import { createAuthClient } from "better-auth/client"
import { phoneNumberClient } from "better-auth/client/plugins"
import { Effect, Redacted } from "effect"
import { expect, test } from "vitest"
import {
  SignInPhoneNumber,
  RequestPhoneNumberPasswordReset,
  ResetPhoneNumberPassword,
  signInPhoneNumberLayer,
  requestPhoneNumberPasswordResetLayer,
  resetPhoneNumberPasswordLayer
} from "../src"

const phoneNumber = "+12025550123"
const password = "fixture-password"
const otp = "012345"
const token = "fixture-token"
const user = { id: "fixture-user", phoneNumber, phoneNumberVerified: true }
const session = { id: "fixture-session", userId: user.id, token }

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
        return Promise.resolve(responses.shift() ?? Response.error())
      }
    }
  })
  const number = Redacted.make(phoneNumber)
  return {
    requests,
    signIn() {
      const command = SignInPhoneNumber.make({
        phoneNumber: number,
        password: Redacted.make(password),
        rememberMe: false
      })
      expect(JSON.stringify(command)).not.toContain(password)
      expect(JSON.stringify(command)).not.toContain(phoneNumber)
      return Effect.runPromise(
        command.effect.pipe(Effect.provide(signInPhoneNumberLayer(client)))
      )
    },
    request() {
      const command = RequestPhoneNumberPasswordReset.make({
        phoneNumber: number
      })
      expect(JSON.stringify(command)).not.toContain(phoneNumber)
      return Effect.runPromise(
        command.effect.pipe(
          Effect.provide(requestPhoneNumberPasswordResetLayer(client))
        )
      )
    },
    reset() {
      const command = ResetPhoneNumberPassword.make({
        phoneNumber: number,
        otp: Redacted.make(otp),
        newPassword: Redacted.make(password)
      })
      for (const value of [otp, phoneNumber, password])
        expect(JSON.stringify(command)).not.toContain(value)
      return Effect.runPromise(
        command.effect.pipe(
          Effect.provide(resetPhoneNumberPasswordLayer(client))
        )
      )
    }
  }
}

test.each([
  [{ session, user }, { _tag: "Accepted" }],
  [
    { session: { ...session, token: "previous" }, user },
    { _tag: "Rejected", reason: "unavailable" }
  ],
  [
    { session: { ...session, userId: "other" }, user },
    { _tag: "Rejected", reason: "unavailable" }
  ],
  [
    { session, user: { ...user, phoneNumber: "+12025550124" } },
    { _tag: "Rejected", reason: "unavailable" }
  ],
  [null, { _tag: "Rejected", reason: "unavailable" }]
])("confirms only a fresh matching session %#", async (current, expected) => {
  const local = receiver(Response.json({ token, user }), Response.json(current))
  expect(await local.signIn()).toStrictEqual(expected)
  expect(local.requests).toStrictEqual([
    {
      path: "/api/auth/sign-in/phone-number",
      body: { phoneNumber, password, rememberMe: false }
    },
    {
      path: "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
      body: null
    }
  ])
})

test.each([
  [
    200,
    { twoFactorRedirect: true, twoFactorMethods: ["otp", "unknown"] },
    { _tag: "ChallengeRequired", methods: ["otp"] }
  ],
  [
    401,
    { code: "PHONE_NUMBER_NOT_VERIFIED" },
    { _tag: "VerificationRequired" }
  ],
  [
    401,
    { code: "INVALID_PHONE_NUMBER_OR_PASSWORD" },
    { _tag: "Rejected", reason: "credentials" }
  ],
  [429, {}, { _tag: "Rejected", reason: "rateLimited" }],
  [200, { user }, { _tag: "Rejected", reason: "unavailable" }]
] as const)(
  "does not fetch a session or send another OTP %#",
  async (status, data, expected) => {
    const local = receiver(Response.json(data, { status }))
    expect(await local.signIn()).toStrictEqual(expected)
    expect(local.requests.map((request) => request.path)).toStrictEqual([
      "/api/auth/sign-in/phone-number"
    ])
  }
)

test.each([
  [{ status: true }, "acknowledged", "reset"],
  [{ status: "true" }, "unconfirmed", "unconfirmed"]
] as const)(
  "recovery uses separate operations without a session read %#",
  async (data, ack, result) => {
    const local = receiver(Response.json(data), Response.json(data))
    expect(await local.request()).toBe(ack)
    expect(await local.reset()).toBe(result)
    expect(local.requests).toStrictEqual([
      {
        path: "/api/auth/phone-number/request-password-reset",
        body: { phoneNumber }
      },
      {
        path: "/api/auth/phone-number/reset-password",
        body: { phoneNumber, otp, newPassword: password }
      }
    ])
  }
)
