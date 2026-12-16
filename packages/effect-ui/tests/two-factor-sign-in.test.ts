import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Cause, Effect, Exit, Redacted } from "effect"
import { expect, test } from "vitest"
import {
  SignInEmail,
  SignInUsername,
  signInEmailLayer,
  signInUsernameLayer
} from "../src"

function fixture(
  kind: "email" | "username",
  respond: (signal: AbortSignal | null | undefined) => Promise<Response>
) {
  const requests: string[] = []
  const user = { id: "fixture-user" }
  const client = createAuthClient({
    baseURL: "http://127.0.0.1:1",
    plugins: [usernameClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const url = new URL(input instanceof Request ? input.url : input)
        requests.push(url.pathname + url.search)
        if (url.pathname === `/api/auth/sign-in/${kind}`) {
          return respond(init?.signal)
        }
        return Promise.resolve(
          Response.json({ user, session: { userId: user.id } })
        )
      }
    }
  })
  const credentials = {
    password: Redacted.make("disposable-fixture"),
    rememberMe: false
  }
  const program =
    kind === "email"
      ? SignInEmail.make({
          ...credentials,
          email: Redacted.make("fixture@example.test")
        }).effect.pipe(Effect.provide(signInEmailLayer(client)))
      : SignInUsername.make({
          ...credentials,
          username: Redacted.make("fixture")
        }).effect.pipe(Effect.provide(signInUsernameLayer(client)))
  return {
    requests,
    run: (signal?: AbortSignal) =>
      Effect.runPromiseExit(program, signal ? { signal } : undefined)
  }
}

test.each(["email", "username"] as const)(
  "%s emits only supported method names and never reads a session during a challenge",
  async (kind) => {
    const { requests, run } = fixture(kind, () =>
      Promise.resolve(
        Response.json({
          twoFactorRedirect: true,
          twoFactorMethods: ["otp", "fixture-extra", "totp", "otp"],
          token: "disposable-fixture-token"
        })
      )
    )
    const exit = await run()
    expect(requests).toStrictEqual([`/api/auth/sign-in/${kind}`])
    expect(Exit.isSuccess(exit) ? exit.value : null).toStrictEqual({
      _tag: "ChallengeRequired",
      methods: ["totp", "otp"]
    })
  }
)

test.each(["email", "username"] as const)(
  "%s fails neither open nor back to normal sign-in for an empty method list",
  async (kind) => {
    const { requests, run } = fixture(kind, () =>
      Promise.resolve(
        Response.json({
          twoFactorRedirect: true,
          twoFactorMethods: []
        })
      )
    )
    const exit = await run()
    expect(requests).toStrictEqual([`/api/auth/sign-in/${kind}`])
    expect(Exit.isSuccess(exit) ? exit.value : null).toStrictEqual({
      _tag: "ChallengeRequired",
      methods: []
    })
  }
)

test.each([
  [
    "normal success",
    { user: { id: "fixture-user" }, twoFactorRedirect: false },
    200,
    { _tag: "Accepted" }
  ],
  [
    "rejects a session belonging to another account",
    { user: { id: "another-user" } },
    200,
    { _tag: "Rejected", reason: "unavailable" }
  ],
  [
    "rejects an empty sign-in identity",
    { user: { id: "" } },
    200,
    { _tag: "Rejected", reason: "unavailable" }
  ],
  [
    "bad credentials",
    { code: "INVALID_EMAIL_OR_PASSWORD" },
    401,
    { _tag: "Rejected", reason: "credentials" }
  ]
] as const)("preserves email %s", async (_, payload, status, outcome) => {
  const { requests, run } = fixture("email", () =>
    Promise.resolve(Response.json(payload, { status }))
  )
  const exit = await run()
  expect(Exit.isSuccess(exit) ? exit.value : null).toStrictEqual(outcome)
  expect(requests).toStrictEqual(
    status === 200
      ? [
          "/api/auth/sign-in/email",
          "/api/auth/get-session?disableCookieCache=true"
        ]
      : ["/api/auth/sign-in/email"]
  )
})

test("preserves email cancellation without checking the session", async () => {
  const started = Promise.withResolvers<AbortSignal | null | undefined>()
  const response = Promise.withResolvers<Response>()
  const { requests, run } = fixture("email", (signal) => {
    started.resolve(signal)
    return response.promise
  })
  const controller = new AbortController()
  const result = run(controller.signal)
  try {
    const signal = await Promise.race([
      started.promise,
      result.then(() => undefined)
    ])
    expect(signal?.aborted).toBe(false)
    controller.abort()
    expect(signal?.aborted).toBe(true)
    const exit = await result
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(
      true
    )
    expect(requests).toStrictEqual(["/api/auth/sign-in/email"])
  } finally {
    controller.abort()
    response.resolve(Response.json(null))
  }
})
