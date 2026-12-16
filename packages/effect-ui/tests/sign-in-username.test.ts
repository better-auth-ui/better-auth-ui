import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Cause, Effect, Exit, Match, Redacted } from "effect"
import { expect, test } from "vitest"

import { type CaptchaTake, SignInUsername, signInUsernameLayer } from "../src"

const username = "Fixture_User"
const password = " fixture-only "
const user = { id: "fixture-user" }
const signedIn = { user, token: "fixture-token" }
const session = { user, session: { userId: user.id } }
const invalidCredentials = () =>
  Response.json({ code: "INVALID_USERNAME_OR_PASSWORD" }, { status: 401 })

function fixture({
  signIn = () => Promise.resolve(Response.json(signedIn)),
  getSession = () => Response.json(session)
}: {
  signIn?: (signal: AbortSignal | null | undefined) => Promise<Response>
  getSession?: () => Response
} = {}) {
  const requests: string[] = []
  const protectedRequests: boolean[] = []
  const sent: {
    usernameMatches: boolean
    passwordMatches: boolean
    rememberMe: boolean | undefined
  }[] = []
  const auth = createAuthClient({
    baseURL: "https://auth.example.test",
    plugins: [usernameClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        protectedRequests.push(
          new Headers(init?.headers).get("x-captcha-response") === "synthetic"
        )
        const url = new URL(
          input instanceof globalThis.Request ? input.url : input
        )
        if (url.pathname === "/api/auth/sign-in/username") {
          requests.push("username")
          if (typeof init?.body === "string") {
            const body: unknown = JSON.parse(init.body)
            // Capture comparisons, not credential values that a failed test could print.
            if (body && typeof body === "object") {
              sent.push({
                usernameMatches:
                  "username" in body && body.username === username,
                passwordMatches:
                  "password" in body && body.password === password,
                rememberMe:
                  "rememberMe" in body && typeof body.rememberMe === "boolean"
                    ? body.rememberMe
                    : undefined
              })
            }
          }
          return signIn(init?.signal)
        } else if (url.pathname === "/api/auth/get-session") {
          requests.push(
            url.searchParams.get("disableCookieCache") === "true"
              ? "fresh session"
              : "cached session"
          )
          return Promise.resolve(getSession())
        }
        requests.push("unexpected route")
        return Promise.reject(new Error("Unexpected fixture route"))
      }
    }
  })

  const run = (rememberMe: boolean, signal?: AbortSignal, take?: CaptchaTake) =>
    Effect.runPromiseExit(
      SignInUsername.make({
        username: Redacted.make(username),
        password: Redacted.make(password),
        rememberMe
      }).effect.pipe(Effect.provide(signInUsernameLayer(auth, take))),
      signal ? { signal } : undefined
    )

  return { requests, sent, run, protectedRequests }
}

test("only username submission receives the challenge, never session confirmation or a retry", async () => {
  const { run, requests, protectedRequests } = fixture()
  let used = false
  const take = () =>
    used
      ? undefined
      : {
          response: Redacted.make("synthetic"),
          reset() {
            used = true
          }
        }
  await run(true, undefined, take)
  expect(used).toBe(true)
  await run(true, undefined, take)
  expect(requests).toStrictEqual(["username", "fresh session"])
  expect(protectedRequests).toStrictEqual([true, false])
})

test.each([true, false])(
  "preserves the identifier and rememberMe=%s and confirms a fresh session",
  async (rememberMe) => {
    const { requests, sent, run } = fixture()
    const result = await run(rememberMe)
    expect(
      Exit.isSuccess(result) &&
        Match.valueTags(result.value, {
          ChallengeRequired: () => false,
          Accepted: (value) => Object.keys(value).length === 1,
          Rejected: () => false
        })
    ).toBe(true)
    expect(requests).toStrictEqual(["username", "fresh session"])
    expect(sent).toStrictEqual([
      { usernameMatches: true, passwordMatches: true, rememberMe }
    ])
  }
)

test.each([
  [
    "invalid credentials",
    { signIn: () => Promise.resolve(invalidCredentials()) },
    "credentials"
  ],
  ["no session", { getSession: () => Response.json(null) }, "unavailable"],
  [
    "coherent session for a different user",
    {
      getSession: () =>
        Response.json({
          user: { id: "other-user" },
          session: { userId: "other-user" }
        })
    },
    "unavailable"
  ],
  [
    "mismatched session owner",
    {
      getSession: () =>
        Response.json({ ...session, session: { userId: "other-user" } })
    },
    "unavailable"
  ]
] as const)(
  "returns a bounded rejection for %s",
  async (_, options, reason) => {
    const { requests, run } = fixture(options)
    const result = await run(false)
    expect(
      Exit.isSuccess(result) &&
        Match.valueTags(result.value, {
          ChallengeRequired: () => false,
          Accepted: () => false,
          Rejected: (value) =>
            value.reason === reason && Object.keys(value).length === 2
        })
    ).toBe(true)
    expect(requests).toStrictEqual(
      reason === "credentials" ? ["username"] : ["username", "fresh session"]
    )
  }
)

test("propagates abort to the username request without checking the session", async () => {
  const started = Promise.withResolvers<AbortSignal | null | undefined>()
  const response = Promise.withResolvers<Response>()
  const { requests, run } = fixture({
    signIn(signal) {
      started.resolve(signal)
      return response.promise
    }
  })
  const controller = new AbortController()
  const result = run(false, controller.signal)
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
    expect(requests).toStrictEqual(["username"])
  } finally {
    controller.abort()
    response.resolve(invalidCredentials())
  }
})
