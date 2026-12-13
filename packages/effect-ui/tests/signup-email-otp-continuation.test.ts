import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Effect, Redacted } from "effect"
import { expect, test } from "vitest"
import * as sdk from "../src"
import { SignUpEmail, signUpEmailLayer } from "../src/sign-up-email"
import {
  SignUpEmailOtpContinuation,
  signUpEmailOtpContinuationLayer
} from "../src/signup-email-otp-continuation"

const address = "person@example.test"
const user = { id: "fresh", email: address, emailVerified: false }
const pending = { user, token: null }
const issued = { user, token: "session-token" }
const args = {
  email: Redacted.make(` ${address.toUpperCase()} `),
  username: Redacted.make("fixture"),
  name: Redacted.make("Fixture"),
  password: Redacted.make("fixture-only")
}
const read = "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const post = "/api/auth/sign-up/email"
function fixture(body: unknown, status = 200, sessionId = user.id) {
  const requests: string[] = []
  const client = createAuthClient({
    baseURL: "https://fixture.example.test",
    plugins: [usernameClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const url = new URL(input instanceof Request ? input.url : input)
        requests.push(`${init?.method} ${url.pathname}${url.search}`)
        return Promise.resolve(
          url.pathname === post
            ? Response.json(body, { status })
            : Response.json({
                user: { id: sessionId },
                session: { userId: sessionId }
              })
        )
      }
    }
  })
  return { client, requests }
}

test.each([
  ["fresh", pending, 200, true, "OfferManualVerification"],
  [
    "synthetic duplicate",
    {
      token: null,
      user: { ...user, id: "synthetic", email: ` ${address.toUpperCase()} ` }
    },
    200,
    true,
    "OfferManualVerification"
  ],
  ["no policy", pending, 200, undefined, "Unconfirmed"],
  ["disabled", pending, 200, false, "Unconfirmed"],
  [
    "mismatch",
    { ...pending, user: { ...user, email: "other@example.test" } },
    200,
    true,
    "Unconfirmed"
  ],
  [
    "verified",
    { ...pending, user: { ...user, emailVerified: true } },
    200,
    true,
    "Unconfirmed"
  ],
  ["missing token", { user }, 200, true, "Unconfirmed"],
  [
    "missing id",
    { ...pending, user: { ...user, id: " " } },
    200,
    true,
    "Unconfirmed"
  ],
  ["wrong status", pending, 201, true, "Unconfirmed"],
  ["unsuccessful", pending, 400, true, "Unconfirmed"],
  ["redirect", { ...pending, redirect: true }, 200, true, "Unconfirmed"],
  [
    "second factor",
    { ...pending, twoFactorRedirect: true },
    200,
    true,
    "Unconfirmed"
  ]
] as const)(
  "%s returns only the neutral outcome",
  async (_, body, status, policy, tag) => {
    const { client, requests } = fixture(body, status)
    const command = SignUpEmailOtpContinuation.make(args)
    const outcome = await Effect.runPromise(
      command.effect.pipe(
        Effect.provide(
          signUpEmailOtpContinuationLayer(
            client,
            policy === undefined
              ? undefined
              : { requireEmailVerification: policy }
          )
        )
      )
    )
    expect(outcome).toStrictEqual({ _tag: tag })
    expect(JSON.stringify(command).toLowerCase()).not.toContain(address)
    expect(requests).toStrictEqual([`POST ${post}`])
  }
)

test.each([
  ["fresh", "Accepted"],
  ["stale", "Unconfirmed"]
] as const)("token with %s session", async (id, tag) => {
  const { client, requests } = fixture(issued, 200, id)
  const outcome = await Effect.runPromise(
    SignUpEmailOtpContinuation.make(args).effect.pipe(
      Effect.provide(
        signUpEmailOtpContinuationLayer(client, {
          requireEmailVerification: true
        })
      )
    )
  )
  expect(outcome).toStrictEqual({ _tag: tag })
  expect(requests).toStrictEqual([`POST ${post}`, `GET ${read}`])
})

test.each([false, true])(
  "configured required field with username=%s is admitted once, never fabricated",
  async (username) => {
    const { client, requests } = fixture(pending)
    const descriptors = [
      {
        name: "department",
        type: "string",
        label: "Department",
        required: true,
        signUp: true
      }
    ] as const
    const policy = { requireEmailVerification: true }
    for (const complete of [false, true]) {
      const { username: name, ...rest } = args
      const fields = {
        ...rest,
        ...(complete && {
          additionalFields: Redacted.make({ department: "Library" })
        })
      }
      const outcome = username
        ? await Effect.runPromise(
            SignUpEmailOtpContinuation.make({
              ...fields,
              username: name
            }).effect.pipe(
              Effect.provide(
                signUpEmailOtpContinuationLayer(client, policy, descriptors)
              )
            )
          )
        : await Effect.runPromise(
            sdk.SignUpWithEmailOtpContinuation.make(fields).effect.pipe(
              Effect.provide(
                sdk.signUpWithEmailOtpContinuationLayer(
                  client,
                  policy,
                  descriptors
                )
              )
            )
          )
      expect(outcome).toStrictEqual({
        _tag: complete ? "OfferManualVerification" : "Rejected"
      })
      expect(requests).toStrictEqual(complete ? [`POST ${post}`] : [])
    }
  }
)

test.each([
  [pending, undefined, "Unconfirmed", false],
  [issued, true, "Accepted", true],
  [pending, true, "OfferManualVerification", false]
] as const)(
  "email-only continuation: %s with policy %s",
  async (body, enabled, tag, reads) => {
    const { client, requests } = fixture(body)
    const { email, name, password } = args
    const outcome = await Effect.runPromise(
      sdk.SignUpWithEmailOtpContinuation.make({
        email,
        name,
        password
      }).effect.pipe(
        Effect.provide(
          sdk.signUpWithEmailOtpContinuationLayer(
            client,
            enabled === undefined
              ? undefined
              : { requireEmailVerification: enabled }
          )
        )
      )
    )
    expect(outcome).toStrictEqual({ _tag: tag })
    expect(requests).toStrictEqual(
      reads ? [`POST ${post}`, `GET ${read}`] : [`POST ${post}`]
    )
  }
)

test("legacy signup does not offer verification", async () => {
  const { client, requests } = fixture(pending)
  expect(
    await Effect.runPromise(
      SignUpEmail.make(args).effect.pipe(
        Effect.provide(signUpEmailLayer(client))
      )
    )
  ).toStrictEqual({ _tag: "Unconfirmed" })
  expect(requests).toStrictEqual([`POST ${post}`])
})
