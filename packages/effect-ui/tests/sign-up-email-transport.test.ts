import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Array, Effect, Redacted, Schema } from "effect"
import { expect, test } from "vitest"

import * as sdk from "../src"

const { SignUpEmail, signUpEmailLayer } = sdk

const fields = {
  name: "Fixture User",
  email: "fixture@example.test",
  username: "fixture_user",
  password: " fixture-only "
}
const exchanged = { token: "fixture-token", user: { id: "fixture-new-user" } }
const compromised = { code: "PASSWORD_COMPROMISED" }
const nested = { error: compromised }
const nearMiss = { code: "password_compromised", message: compromised.code }
const redirect = { ...compromised, redirect: true }
const rejected = "PasswordCompromised"

test.each([
  ["matching session", 200, "fixture-new-user", "Accepted", true],
  ["stale session", 200, "fixture-existing-user", "Unconfirmed", true],
  ["provider rejection", 503, null, "Unconfirmed", false],
  ["empty success body", 200, null, "Unconfirmed", false],
  ["unexpected redirect directive", 200, null, "Unconfirmed", false],
  ["exact code", 400, compromised, rejected, false],
  ["nested code", 400, nested, rejected, false],
  ["near miss", 400, nearMiss, "Unconfirmed", false],
  ["redirect status", 302, compromised, "Unconfirmed", false],
  ["redirect error body", 400, redirect, "Unconfirmed", false],
  ["rate limited", 429, compromised, "Unconfirmed", false],
  ["unavailable", 503, compromised, "Unconfirmed", false],
  ["transport exception", 400, null, "Unconfirmed", false],
  ["session error", 200, null, "Unconfirmed", true],
  ["success code without issuance", 200, null, "Unconfirmed", false]
] as const)(
  "username-enabled Better Auth transport: %s",
  async (scenario, status, reply, tag, reads) => {
    const requests: { path: string; init?: RequestInit | undefined }[] = []
    const auth = createAuthClient({
      baseURL: "https://auth.example.test",
      plugins: [usernameClient()],
      fetchOptions: {
        retry: 1,
        customFetchImpl(input, init) {
          const url = new URL(
            input instanceof globalThis.Request ? input.url : input
          )
          requests.push({ path: url.pathname + url.search, init })
          if (url.pathname === "/api/auth/sign-up/email") {
            if (scenario === "transport exception") {
              return Promise.reject({ ...compromised, status })
            } else if (status !== 200) {
              return Promise.resolve(
                Response.json(
                  typeof reply === "object" && reply !== null
                    ? reply
                    : { message: "fixture only" },
                  { status }
                )
              )
            } else if (scenario === "success code without issuance") {
              return Promise.resolve(Response.json(compromised))
            } else if (scenario === "empty success body") {
              return Promise.resolve(new Response(""))
            } else if (scenario === "unexpected redirect directive") {
              return Promise.resolve(
                Response.json({ ...exchanged, redirect: true, url: "/" })
              )
            }
            return Promise.resolve(Response.json(exchanged))
          } else if (url.pathname === "/api/auth/get-session") {
            if (scenario === "session error") {
              return Promise.resolve(
                Response.json(compromised, { status: 400 })
              )
            }
            return Promise.resolve(
              Response.json({
                session: { userId: reply, token: "fixture-token" },
                user: { id: reply }
              })
            )
          }
          throw new Error("Unexpected fixture request")
        }
      }
    })
    const args = {
      name: Redacted.make(fields.name),
      email: Redacted.make(fields.email),
      username: Redacted.make(fields.username),
      password: Redacted.make(fields.password)
    }

    const write = { path: "/api/auth/sign-up/email", method: "POST" }
    const read = {
      path: "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
      method: "GET"
    }
    function expectRequests() {
      expect(
        Array.map(requests, ({ path, init }) => ({
          path,
          method: init?.method
        }))
      ).toStrictEqual(reads ? [write, read] : [write])
      expect(requests[0]?.init?.body).toBe(JSON.stringify(fields))
      expect(requests[0]?.init?.redirect).toBe("error")
      expect(requests[1]?.init?.cache).toBe(reads ? "no-store" : undefined)
      expect(requests[1]?.init?.redirect).toBe(reads ? "error" : undefined)
      requests.length = 0
    }

    const legacy = await Effect.runPromise(
      SignUpEmail.make(args).effect.pipe(Effect.provide(signUpEmailLayer(auth)))
    )
    expect(legacy).toStrictEqual({
      _tag: tag === "PasswordCompromised" ? "Unconfirmed" : tag
    })
    expectRequests()
    const detailed = await Effect.runPromise(
      sdk.SignUpEmailDetailed.make(args).effect.pipe(
        Effect.provide(sdk.signUpEmailDetailedLayer(auth))
      )
    )
    expect(detailed).toStrictEqual({ _tag: tag })
    expectRequests()
  }
)

test("does not widen the legacy signup result schema", () => {
  expect(Schema.is(sdk.SignUpOutcome)({ _tag: "PasswordCompromised" })).toBe(
    false
  )
})
