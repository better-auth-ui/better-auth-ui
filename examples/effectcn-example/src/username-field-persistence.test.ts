import {
  accountSettingsLayer,
  ReadAccountSettings,
  SignUpEmail,
  signUpEmailLayer,
  UpdateAccountProfile
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Effect, Redacted } from "effect"
import { request } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it("reloads distinct raw and display usernames after registration and an authenticated profile edit", async () => {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true
  })
  const api = await request.newContext({
    baseURL: example.origin,
    extraHTTPHeaders: { Origin: example.origin },
    maxRedirects: 0
  })
  try {
    const profile = "/api/auth/account-settings"
    const registration = {
      name: "Fixture",
      email: "distinct@example.test",
      password: "disposable-test-password",
      username: "raw.first",
      displayUsername: "FirstDisplay"
    }
    const requests: { path: string; status: number }[] = []
    const send = async (path: string, init: RequestInit) => {
      const response = await api.fetch(path, {
        method: init.method ?? "GET",
        headers: Object.fromEntries(new Headers(init.headers)),
        ...(typeof init.body === "string" && { data: init.body })
      })
      requests.push({
        path: new URL(path, example.origin).pathname,
        status: response.status()
      })
      return new Response(await response.text(), {
        status: response.status(),
        headers: {
          "Content-Type":
            response.headers()["content-type"] ?? "application/json"
        }
      })
    }
    const client = createAuthClient({
      baseURL: example.origin,
      plugins: [usernameClient()],
      fetchOptions: {
        customFetchImpl: (input, init) =>
          send(
            input instanceof Request ? input.url : globalThis.String(input),
            init ?? {}
          )
      }
    })
    const signup = await Effect.runPromise(
      SignUpEmail.make({
        username: Redacted.make(registration.username),
        displayUsername: Redacted.make(registration.displayUsername),
        name: Redacted.make(registration.name),
        password: Redacted.make(registration.password),
        email: Redacted.make(registration.email)
      }).effect.pipe(Effect.provide(signUpEmailLayer(client)))
    )
    expect(requests).toStrictEqual([
      { path: "/api/auth/sign-up/email", status: 200 },
      { path: "/api/auth/get-session", status: 200 }
    ])
    expect(signup).toStrictEqual({ _tag: "Accepted" })
    const settings = accountSettingsLayer(send, { displayUsername: true })
    const read = () =>
      Effect.runPromise(
        ReadAccountSettings.make().effect.pipe(Effect.provide(settings))
      )
    expect(await read()).toMatchObject({
      profile: {
        username: registration.username,
        displayUsername: registration.displayUsername
      }
    })
    const patch = { username: "raw.second", displayUsername: "SecondDisplay" }
    expect(
      await Effect.runPromise(
        UpdateAccountProfile.make(patch).effect.pipe(Effect.provide(settings))
      )
    ).toBe("confirmed")
    expect(await read()).toMatchObject({ profile: patch })
    expect(await (await api.get(profile)).json()).not.toHaveProperty(
      "profile.displayUsername"
    )
  } finally {
    await api.dispose()
    await example.close()
  }
})
