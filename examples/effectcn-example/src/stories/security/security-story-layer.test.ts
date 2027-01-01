import { Effect, Redacted } from "effect"
import { expect, it, vi } from "vitest"
import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  ReadSecurityAccounts,
  ReadSecuritySessions,
  RevokeSecuritySession,
  UnlinkSecurityAccount
} from "../../components/auth/settings/security/commands"
import { makeSecurityStoryLayer } from "./security-story-layer"

const changePassword = (currentPassword: string) =>
  ChangeSecurityPassword.make({
    currentPassword: Redacted.make(currentPassword),
    newPassword: Redacted.make("new-storybook-password"),
    revokeOtherSessions: true
  }).effect

it("keeps session and account changes local to a single Storybook canvas", () => {
  const app = Effect.gen(function* () {
    const initialSessions = yield* ReadSecuritySessions.make().effect
    expect(initialSessions).toMatchObject({
      _tag: "Loaded",
      sessions: [{ id: "storybook-current" }, { id: "storybook-other" }]
    })
    expect(
      yield* RevokeSecuritySession.make({ id: "storybook-current" }).effect
    ).toBe("unconfirmed")
    expect(yield* ReadSecuritySessions.make().effect).toStrictEqual(
      initialSessions
    )
    expect(
      yield* RevokeSecuritySession.make({ id: "storybook-other" }).effect
    ).toBe("confirmed")
    expect(yield* ReadSecuritySessions.make().effect).toMatchObject({
      _tag: "Loaded",
      sessions: [{ id: "storybook-current" }]
    })
    expect(
      yield* ReadSecuritySessions.make().effect.pipe(
        Effect.provide(makeSecurityStoryLayer())
      )
    ).toStrictEqual(initialSessions)
    expect(
      yield* UnlinkSecurityAccount.make({ id: "storybook-github" }).effect
    ).toBe("confirmed")
    expect(yield* ReadSecurityAccounts.make().effect).toMatchObject({
      _tag: "Loaded",
      accounts: [{ providerId: "credential" }]
    })
  })
  return Effect.runPromise(app.pipe(Effect.provide(makeSecurityStoryLayer())))
})

it("does not authorize providers and leaves other sessions intact when the demo password is wrong", async () => {
  const app = Effect.gen(function* () {
    const accounts = yield* ReadSecurityAccounts.make().effect
    const sessions = yield* ReadSecuritySessions.make().effect
    expect(
      yield* LinkSecurityAccount.make({ providerId: "google" }).effect
    ).toBe("unavailable")
    expect(yield* ReadSecurityAccounts.make().effect).toStrictEqual(accounts)

    expect(yield* changePassword("not-the-preview-password")).toBe(
      "unconfirmed"
    )
    expect(yield* ReadSecuritySessions.make().effect).toStrictEqual(sessions)
    expect(yield* changePassword("current-password")).toBe("confirmed")
    expect(yield* ReadSecuritySessions.make().effect).toMatchObject({
      _tag: "Loaded",
      sessions: [{ id: "storybook-current" }]
    })
  })
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Storybook must not send requests"))
  try {
    await Effect.runPromise(app.pipe(Effect.provide(makeSecurityStoryLayer())))
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
