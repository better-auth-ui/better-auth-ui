import { ssoClient } from "@better-auth/sso/client"
import { createAuthClient } from "better-auth/client"
import { Effect, Redacted } from "effect"
import { expect, it, vi } from "vitest"
import { discoverSso } from "./components/auth/sso/discovery"
import {
  StartSocialSignIn,
  socialSignInLayer
} from "./components/auth/magic-link/magic-link"

it.each(["social", "sso"] as const)(
  "sends one CAPTCHA response only to the selected %s endpoint and resets on failure",
  async (method) => {
    const calls: [string, boolean][] = []
    const client = createAuthClient({
      baseURL: "http://localhost:3100",
      plugins: [ssoClient({ domainVerification: { enabled: true } })],
      fetchOptions: {
        customFetchImpl(input, init) {
          const path = new URL(input instanceof Request ? input.url : input)
            .pathname
          calls.push([
            path,
            new Headers(init?.headers).get("x-captcha-response") === "synthetic"
          ])
          return Promise.resolve(
            Response.json({ code: "UNAVAILABLE" }, { status: 403 })
          )
        }
      }
    })
    const reset = vi.fn<() => void>()
    const take = vi
      .fn<
        () => { response: Redacted.Redacted; reset: () => void } | undefined
      >()
      .mockReturnValueOnce({
        response: Redacted.make("synthetic"),
        reset
      })
    const navigate = vi.fn<(url: string) => void>()
    const run = () =>
      method === "social"
        ? Effect.runPromise(
            StartSocialSignIn.make({ provider: "github" }).effect.pipe(
              Effect.provide(socialSignInLayer(client, take))
            )
          )
        : discoverSso(
            client,
            {
              email: "person@example.test",
              origin: "http://localhost:3100",
              redirectTo: "/",
              providerOrigins: [],
              navigate,
              signal: new AbortController().signal
            },
            take
          )
    const failure = method === "social" ? false : "failed"
    expect(await run()).toBe(failure)
    expect(await run()).toBe(failure)
    expect(calls).toStrictEqual([[`/api/auth/sign-in/${method}`, true]])
    expect(reset).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  }
)
