import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  SessionStatus,
  SignInEmail,
  SignOut,
  signInEmailLayer
} from "../src"

function authFixture() {
  let signedIn = false
  const subject = "synthetic-account"
  const requests: string[] = []
  const authClient = createAuthClient({
    baseURL: "http://127.0.0.1:9",
    fetchOptions: {
      customFetchImpl: (input) => {
        const { pathname } = new URL(
          input instanceof globalThis.Request
            ? input.url
            : globalThis.String(input)
        )
        requests.push(pathname)
        if (pathname === "/api/auth/sign-in/email") {
          signedIn = true
          return Promise.resolve(Response.json({ user: { id: subject } }))
        } else if (pathname === "/api/auth/get-session") {
          return Promise.resolve(
            Response.json(
              signedIn
                ? { session: { userId: subject }, user: { id: subject } }
                : null
            )
          )
        } else if (pathname === "/api/auth/sign-out") {
          signedIn = false
          return Promise.resolve(Response.json({ success: true }))
        }
        return Promise.reject(
          new Error(`Unexpected fixture route: ${pathname}`)
        )
      }
    }
  })
  return { authClient, requests }
}

it("composes Sign In, session status, and Sign Out from one app client", async () => {
  const { authClient, requests } = authFixture()
  const authSettings = AuthSettings.layer({ authClient })
  const layers = Layer.mergeAll(
    SignInEmail.layer,
    SessionStatus.layer,
    SignOut.layer
  ).pipe(Layer.provideMerge(authSettings))

  await Effect.runPromise(
    Effect.gen(function* () {
      const settings = yield* AuthSettings
      expect(settings.authClient).toBe(authClient)
      expect(settings.locale.languageTag).toBe("en-US")
      expect(requests).toStrictEqual([])
      expect(yield* SessionStatus.make().effect).toBe("anonymous")
      expect(
        yield* SignInEmail.make({
          email: Redacted.make("synthetic@example.test"),
          password: Redacted.make("synthetic-password"),
          rememberMe: false
        }).effect
      ).toStrictEqual({ _tag: "Accepted" })
      expect(yield* SessionStatus.make().effect).toBe("signedIn")
      expect(yield* SignOut.make().effect).toBe("signedOut")
      expect(yield* SessionStatus.make().effect).toBe("anonymous")
    }).pipe(Effect.provide(layers))
  )

  expect(requests).toStrictEqual([
    "/api/auth/get-session",
    "/api/auth/sign-in/email",
    "/api/auth/get-session",
    "/api/auth/get-session",
    "/api/auth/sign-out",
    "/api/auth/get-session",
    "/api/auth/get-session"
  ])
})

it("keeps the direct Sign In adapter usable without settings", async () => {
  const { authClient, requests } = authFixture()

  const result = await Effect.runPromise(
    SignInEmail.make({
      email: Redacted.make("synthetic@example.test"),
      password: Redacted.make("synthetic-password"),
      rememberMe: false
    }).effect.pipe(Effect.provide(signInEmailLayer(authClient)))
  )

  expect(result).toStrictEqual({ _tag: "Accepted" })
  expect(requests).toStrictEqual([
    "/api/auth/sign-in/email",
    "/api/auth/get-session"
  ])
})
