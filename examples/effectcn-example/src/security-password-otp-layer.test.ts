import { Effect, Redacted } from "effect"
import { MessageLog } from "effect/ui"
import { expect, it } from "vitest"
import {
  EstablishOtpPassword,
  setPasswordOtpLayer
} from "./components/auth/email-otp/set-password-otp-commands"

const credential = {
  providerId: "credential",
  canUnlink: false,
  accountId: "local"
}
function snapshot(credentialed: boolean, id = "original") {
  return {
    canChangePassword: credentialed,
    linkedAccounts: credentialed ? [credential] : [],
    linkableProviders: [],
    sessions: [
      {
        current: true,
        sessionId: id,
        createdAt: "2025-01-01T00:00:00Z",
        expiresAt: "2025-02-01T00:00:00Z",
        userAgent: null
      }
    ]
  }
}
it.each([
  { before: snapshot(true), after: null, expected: "unconfirmed", posts: 0 },
  {
    before: snapshot(false),
    after: snapshot(false),
    expected: "unconfirmed",
    posts: 1
  },
  {
    before: snapshot(false),
    after: snapshot(true, "other"),
    expected: "unconfirmed",
    posts: 1
  },
  {
    before: snapshot(false),
    after: null,
    expected: "signInRequired",
    posts: 1
  },
  {
    before: snapshot(false),
    after: snapshot(true),
    expected: "established",
    posts: 1
  }
])(
  "requires fresh credential proof, row %#",
  async ({ before, after, expected, posts }) => {
    let writes = 0
    let reads = 0
    const password = "private-test-password"
    const otp = "0192"
    const command = EstablishOtpPassword.make({
      otp: Redacted.make(otp),
      newPassword: Redacted.make(password)
    })
    const history = JSON.stringify(MessageLog.encodeCommand(command))
    expect(history).not.toMatch(/private-test-password|0192/u)
    const layer = setPasswordOtpLayer((path, init) => {
      if (init.method === "GET") {
        reads++
        return Promise.resolve(Response.json(reads === 1 ? before : after))
      }
      writes++
      expect(path).toBe("/api/auth/security-settings/password/setup")
      expect(init.credentials).toBe("same-origin")
      expect(init.redirect).toBe("error")
      expect(
        Object.is(init.body, JSON.stringify({ otp, newPassword: password }))
      ).toBe(true)
      return Promise.resolve(Response.json({ confirmed: true }))
    })
    expect(
      await Effect.runPromise(command.effect.pipe(Effect.provide(layer)))
    ).toBe(expected)
    expect(writes).toBe(posts)
  }
)
