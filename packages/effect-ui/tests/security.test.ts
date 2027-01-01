import { Effect, Exit, Redacted } from "effect"
import { expect, test, vi } from "vitest"
import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  MutateSecuritySettings,
  ReadSecurityAccountsDetailed,
  ReadSecuritySessionsDetailed,
  ReadSecuritySettings,
  RevokeOtherSecuritySessions,
  RevokeSecuritySession,
  UnlinkSecurityAccount,
  securitySettingsApiPath,
  securitySettingsLayer
} from "../src"

const snapshot = {
  canChangePassword: true,
  sessions: [
    {
      sessionId: "opaque-session-id",
      current: true,
      userAgent: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-02-01T00:00:00.000Z"
    }
  ],
  linkedAccounts: [
    {
      accountId: "local-account-id",
      providerId: "credential",
      canUnlink: false
    }
  ],
  linkableProviders: []
}

const api = "/api/auth/security-settings"

function read(send: Parameters<typeof securitySettingsLayer>[0]) {
  return Effect.runPromise(
    ReadSecuritySettings.make().effect.pipe(
      Effect.provide(securitySettingsLayer(send))
    )
  )
}

test("Security commands use the same-origin private transport and only return explicit confirmation", async () => {
  expect(securitySettingsApiPath).toBe(api)
  const send = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    (path) =>
      Promise.resolve(
        Response.json(path === api ? snapshot : { confirmed: true })
      )
  )
  const layer = securitySettingsLayer(send)
  const currentPassword = Redacted.make("old-fixture-password")
  const newPassword = Redacted.make("new-fixture-password")
  expect(await read(send)).toStrictEqual(snapshot)
  expect(
    await Effect.runPromise(
      Effect.gen(function* () {
        return [
          yield* ChangeSecurityPassword.make({ currentPassword, newPassword })
            .effect,
          yield* RevokeSecuritySession.make({ sessionId: "opaque-session-id" })
            .effect,
          yield* RevokeOtherSecuritySessions.make().effect,
          yield* LinkSecurityAccount.make({ providerId: "example" }).effect,
          yield* UnlinkSecurityAccount.make({ accountId: "local-account-id" })
            .effect
        ]
      }).pipe(Effect.provide(layer))
    )
  ).toStrictEqual([true, true, true, true, true])
  expect(
    send.mock.calls.map(([path, init]) => [path, init.method, init.body])
  ).toStrictEqual([
    [api, "GET", undefined],
    [
      `${api}/password`,
      "POST",
      JSON.stringify({
        currentPassword: "old-fixture-password",
        newPassword: "new-fixture-password"
      })
    ],
    [
      `${api}/sessions/revoke`,
      "POST",
      JSON.stringify({ sessionId: "opaque-session-id" })
    ],
    [`${api}/sessions/revoke-others`, "POST", "{}"],
    [`${api}/accounts/link`, "POST", JSON.stringify({ providerId: "example" })],
    [
      `${api}/accounts/unlink`,
      "POST",
      JSON.stringify({ accountId: "local-account-id" })
    ]
  ])
  for (const [, init] of send.mock.calls) {
    expect(init).toMatchObject({
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: expect.any(AbortSignal)
    })
  }
})

test("Security transport maps denied, unavailable, malformed and non-confirming responses to null or false", async () => {
  for (const reply of [
    () => Response.json({ confirmed: true }, { status: 401 }),
    () => Response.json(null),
    () => Response.json({ confirmed: false }),
    () => Response.json({ confirmed: true, token: "untrusted-extra-field" }),
    () => new Response("invalid JSON"),
    () => {
      throw new Error("unavailable")
    }
  ]) {
    const send = () => Promise.resolve().then(reply)
    expect(await read(send)).toBeNull()
    expect(
      await Effect.runPromise(
        RevokeOtherSecuritySessions.make().effect.pipe(
          Effect.provide(securitySettingsLayer(send))
        )
      )
    ).toBe(false)
  }
})

test("card-level reads distinguish session freshness without widening legacy results", async () => {
  const layer = securitySettingsLayer((path) =>
    Promise.resolve(
      path === `${api}/accounts`
        ? Response.json({
            email: "fixture@example.test",
            canChangePassword: snapshot.canChangePassword,
            linkedAccounts: snapshot.linkedAccounts,
            linkableProviders: snapshot.linkableProviders
          })
        : Response.json(
            { confirmed: false, reason: "reauthentication-required" },
            { status: 403 }
          )
    )
  )
  expect(
    await Effect.runPromise(
      Effect.gen(function* () {
        return {
          accounts: yield* ReadSecurityAccountsDetailed.make().effect,
          sessions: yield* ReadSecuritySessionsDetailed.make().effect,
          aggregate: yield* ReadSecuritySettings.make().effect,
          detailed: yield* MutateSecuritySettings.make({
            operation: { _tag: "RevokeOthers" }
          }).effect,
          legacy: yield* RevokeOtherSecuritySessions.make().effect
        }
      }).pipe(Effect.provide(layer))
    )
  ).toStrictEqual({
    accounts: {
      _tag: "Loaded",
      email: Redacted.make("fixture@example.test"),
      canChangePassword: snapshot.canChangePassword,
      linkedAccounts: snapshot.linkedAccounts,
      linkableProviders: snapshot.linkableProviders
    },
    sessions: { _tag: "ReauthenticationRequired" },
    aggregate: null,
    detailed: "reauthentication-required",
    legacy: false
  })
})

test("Security command cancellation aborts the request rather than confirming it", async () => {
  const controller = new AbortController()
  const request = Promise.withResolvers<AbortSignal>()
  const send = (_path: string, init: RequestInit) => {
    if (init.signal) request.resolve(init.signal)
    return new Promise<Response>(() => {})
  }
  const result = Effect.runPromiseExit(
    RevokeOtherSecuritySessions.make().effect.pipe(
      Effect.provide(securitySettingsLayer(send))
    ),
    { signal: controller.signal }
  )
  const signal = await request.promise
  controller.abort()
  expect(Exit.isFailure(await result)).toBe(true)
  expect(signal.aborted).toBe(true)
})
