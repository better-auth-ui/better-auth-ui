import { Effect, Exit, Redacted } from "effect"
import { expect, test } from "vitest"

import { securityViewLayer } from "./components/auth/settings/security-live-layer"
import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  ReadSecurityAccounts,
  ReadSecuritySessions,
  RequestSecurityPasswordReset,
  RevokeSecuritySession,
  RevokeSecuritySessions,
  UnlinkSecurityAccount
} from "./components/auth/settings/security/commands"

const api = "/api/auth/security-settings"
const snapshot = {
  email: "fixture@example.test",
  canChangePassword: true,
  linkedAccounts: [
    { accountId: "local-id", providerId: "credential", canUnlink: false }
  ],
  sessions: [
    {
      sessionId: "current-id",
      current: true,
      userAgent: "Fixture/1 (Windows NT) Edg/1",
      createdAt: "2026-03-04T00:00:00.000Z",
      expiresAt: "2026-04-04T00:00:00.000Z"
    }
  ],
  linkableProviders: []
}

const currentPassword = Redacted.make("current-fixture-password")
const newPassword = Redacted.make("updated-fixture-password")
const changePassword = ChangeSecurityPassword.make({
  currentPassword,
  newPassword,
  revokeOtherSessions: true
}).effect

test("the public view layer projects private reads and forwards only the command-specific arguments", async () => {
  const seen: { path: string; body: RequestInit["body"] }[] = []
  const layer = securityViewLayer({
    fetch: (path, init) => {
      seen.push({ path, body: init.body })
      expect(init).toMatchObject({
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store"
      })
      if (path === `${api}/accounts`) {
        const { email, canChangePassword, linkedAccounts, linkableProviders } =
          snapshot
        return Promise.resolve(
          Response.json({
            email,
            canChangePassword,
            linkedAccounts,
            linkableProviders
          })
        )
      }
      if (path === `${api}/sessions`)
        return Promise.resolve(Response.json({ sessions: snapshot.sessions }))
      if (path.endsWith("/accounts/link")) {
        return Promise.resolve(
          Response.json(
            { confirmed: false, reason: "unavailable" },
            { status: 409 }
          )
        )
      }
      return Promise.resolve(Response.json({ confirmed: true }))
    }
  })
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const accounts = yield* ReadSecurityAccounts.make().effect
      const sessions = yield* ReadSecuritySessions.make().effect
      const outcomes = [
        yield* changePassword,
        yield* RevokeSecuritySession.make({ id: "other-id" }).effect,
        yield* RevokeSecuritySessions.make({ scope: "other" }).effect,
        yield* RevokeSecuritySessions.make({ scope: "all" }).effect,
        yield* RequestSecurityPasswordReset.make({ method: "otp" }).effect,
        yield* RequestSecurityPasswordReset.make({ method: "link" }).effect,
        yield* LinkSecurityAccount.make({ providerId: "unconfigured" }).effect,
        yield* UnlinkSecurityAccount.make({ id: "local-id" }).effect
      ]
      return { accounts, sessions, outcomes }
    }).pipe(Effect.provide(layer))
  )
  expect(result.accounts).toStrictEqual({
    _tag: "Loaded",
    email: Redacted.make(snapshot.email),
    accounts: [{ id: "local-id", providerId: "credential" }]
  })
  expect(result.sessions).toStrictEqual({
    _tag: "Loaded",
    sessions: [
      {
        id: "current-id",
        current: true,
        browser: "Edge",
        os: "Windows",
        mobile: false,
        createdLabel: "2026-03-04"
      }
    ]
  })
  expect(result.outcomes).toStrictEqual([
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "unavailable",
    "confirmed"
  ])
  expect(seen).toStrictEqual([
    { path: `${api}/accounts`, body: undefined },
    { path: `${api}/sessions`, body: undefined },
    {
      path: `${api}/password`,
      body: JSON.stringify({
        currentPassword: "current-fixture-password",
        newPassword: "updated-fixture-password"
      })
    },
    {
      path: `${api}/sessions/revoke`,
      body: JSON.stringify({ sessionId: "other-id" })
    },
    { path: `${api}/sessions/revoke-others`, body: "{}" },
    { path: `${api}/sessions/revoke-all`, body: "{}" },
    {
      path: `${api}/password/recovery`,
      body: JSON.stringify({ method: "otp" })
    },
    {
      path: `${api}/password/recovery`,
      body: JSON.stringify({ method: "link" })
    },
    {
      path: `${api}/accounts/link`,
      body: JSON.stringify({ providerId: "unconfigured" })
    },
    {
      path: `${api}/accounts/unlink`,
      body: JSON.stringify({ accountId: "local-id" })
    }
  ])
})

test.each([
  [
    403,
    { confirmed: false, reason: "reauthentication-required" },
    "ReauthenticationRequired",
    "reauthentication-required"
  ],
  [403, { confirmed: false }, "Unavailable", "unconfirmed"],
  [
    400,
    { confirmed: false, reason: "compromised" },
    "Unavailable",
    "compromised"
  ],
  [
    200,
    { confirmed: true, redirect: "https://unconfigured.invalid" },
    "Unavailable",
    "unconfirmed"
  ]
] as const)(
  "the bridge keeps typed provider outcomes scoped to the relevant operation (%s, %j)",
  async (status, body, read, change) => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        return {
          read: yield* ReadSecuritySessions.make().effect,
          change: yield* changePassword,
          link: yield* LinkSecurityAccount.make({ providerId: "unconfigured" })
            .effect
        }
      }).pipe(
        Effect.provide(
          securityViewLayer({
            fetch: () => Promise.resolve(Response.json(body, { status }))
          })
        )
      )
    )
    expect(result).toStrictEqual({
      read: { _tag: read },
      change,
      link: change === "reauthentication-required" ? change : "unconfirmed"
    })
  }
)

test("interrupting the view layer aborts the in-flight SDK request", async () => {
  const abort = new AbortController()
  const received = Promise.withResolvers<AbortSignal>()
  const result = Effect.runPromiseExit(
    changePassword.pipe(
      Effect.provide(
        securityViewLayer({
          fetch: (_path, init) => {
            if (init.signal) received.resolve(init.signal)
            return new Promise<Response>(() => {})
          }
        })
      )
    ),
    { signal: abort.signal }
  )
  const signal = await received.promise
  abort.abort()
  expect(Exit.isFailure(await result)).toBe(true)
  expect(signal.aborted).toBe(true)
})
