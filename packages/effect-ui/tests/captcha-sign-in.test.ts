import { createAuthClient } from "better-auth/client"
import { Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import { captchaSignInEmailLayer, SignInEmail } from "../src"

it("consumes a challenge only for the email request and settles it even on rejection", async () => {
  const calls: boolean[] = []
  let settled = 0
  let available = true
  const client = createAuthClient({
    baseURL: "http://localhost:3100",
    fetchOptions: {
      customFetchImpl: (_, init) => {
        calls.push(
          new Headers(init?.headers).get("x-captcha-response") === "synthetic"
        )
        return Promise.resolve(
          Response.json({ code: "INVALID_EMAIL_OR_PASSWORD" }, { status: 401 })
        )
      }
    }
  })
  const layer = captchaSignInEmailLayer(client, () => {
    if (!available) return undefined
    available = false
    return {
      response: Redacted.make("synthetic"),
      reset: () => {
        settled++
      }
    }
  })
  const run = () =>
    Effect.runPromise(
      SignInEmail.make({
        email: Redacted.make("preview@example.test"),
        password: Redacted.make("synthetic"),
        rememberMe: false
      }).effect.pipe(Effect.provide(layer))
    )
  expect(await run()).toMatchObject({ _tag: "Rejected", reason: "credentials" })
  expect(await run()).toMatchObject({ _tag: "Rejected", reason: "unavailable" })
  expect(calls).toStrictEqual([true])
  expect(settled).toBe(1)
})
