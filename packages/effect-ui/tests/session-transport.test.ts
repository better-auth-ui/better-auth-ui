import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { expect, test } from "vitest"

import {
  SessionStatus,
  SignOut,
  sessionStatusLayer,
  signOutLayer
} from "../src"

test.each([
  ["empty JSON body", "", "unavailable", "unconfirmed"],
  ["literal JSON null", "null", "anonymous", "signedOut"],
  [
    "matching session",
    JSON.stringify({
      session: { userId: "fixture-user", token: "fixture-token" },
      user: { id: "fixture-user" }
    }),
    "signedIn",
    "unconfirmed"
  ]
] as const)(
  "vanilla Better Auth transport: %s",
  async (_, body, status, outcome) => {
    const requests: { path: string; method: string | undefined }[] = []
    const signOutBodies: RequestInit["body"][] = []
    const auth = createAuthClient({
      baseURL: "https://auth.example.test",
      fetchOptions: {
        customFetchImpl(input, init) {
          const url =
            input instanceof globalThis.Request
              ? new URL(input.url)
              : new URL(input)
          requests.push({
            path: url.pathname + url.search,
            method: init?.method
          })
          if (url.pathname === "/api/auth/get-session") {
            return Promise.resolve(
              new Response(body, {
                headers: { "content-type": "application/json" }
              })
            )
          } else if (url.pathname === "/api/auth/sign-out") {
            signOutBodies.push(init?.body)
            return Promise.resolve(Response.json({ success: true }))
          }
          throw new Error("Unexpected fixture request")
        }
      }
    })
    const session = await Effect.runPromise(
      SessionStatus.make().effect.pipe(Effect.provide(sessionStatusLayer(auth)))
    )
    const signOut = await Effect.runPromise(
      SignOut.make().effect.pipe(Effect.provide(signOutLayer(auth)))
    )

    const read = {
      path: "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
      method: "GET"
    }
    expect(requests).toStrictEqual([
      read,
      { path: "/api/auth/sign-out", method: "POST" },
      read
    ])
    expect(signOutBodies).toStrictEqual([
      JSON.stringify({ disableRedirect: true })
    ])
    expect({ session, signOut }).toStrictEqual({
      session: status,
      signOut: outcome
    })
  }
)
