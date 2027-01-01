import { Array, Effect, Layer, Redacted } from "effect"
import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  ReadSecurityAccounts,
  ReadSecuritySessions,
  RequestSecurityPasswordReset,
  RevokeSecuritySession,
  RevokeSecuritySessions,
  UnlinkSecurityAccount
} from "../../components/auth/settings/security/commands"

export const previewSocialProviders = [{ id: "github" }, { id: "google" }]

// A fresh layer owns each canvas's fixtures; none of these commands call a host.
export function makeSecurityStoryLayer() {
  const email = Redacted.make("ada@example.test")
  let accounts = [
    { id: "storybook-credential", providerId: "credential" },
    {
      id: "storybook-github",
      providerId: "github",
      displayName: "ada-lovelace"
    }
  ]
  let sessions = [
    {
      id: "storybook-current",
      current: true,
      browser: "Chrome",
      os: "Linux",
      mobile: false,
      createdLabel: "Today"
    },
    {
      id: "storybook-other",
      current: false,
      browser: "Firefox",
      os: "Android",
      mobile: true,
      createdLabel: "Yesterday"
    }
  ]
  let signedOut = false
  const revokeOtherSessions = () => {
    sessions = Array.filter(sessions, (session) => session.current)
  }

  return Layer.mergeAll(
    ReadSecurityAccounts.toLayer(() =>
      Effect.sync(() =>
        signedOut
          ? { _tag: "Unavailable" }
          : { _tag: "Loaded", email, accounts }
      )
    ),
    ReadSecuritySessions.toLayer(() =>
      Effect.sync(() =>
        signedOut ? { _tag: "Unavailable" } : { _tag: "Loaded", sessions }
      )
    ),
    ChangeSecurityPassword.toLayer(({ currentPassword }) =>
      Effect.sync(() => {
        if (
          signedOut ||
          Redacted.value(currentPassword) !== "current-password"
        ) {
          return "unconfirmed"
        }
        revokeOtherSessions()
        return "confirmed"
      })
    ),
    RequestSecurityPasswordReset.toLayer(() => Effect.succeed("unconfirmed")),
    LinkSecurityAccount.toLayer(() => Effect.succeed("unavailable")),
    UnlinkSecurityAccount.toLayer(({ id }) =>
      Effect.sync(() => {
        if (
          signedOut ||
          !Array.some(
            accounts,
            (account) =>
              account.id === id && account.providerId !== "credential"
          )
        ) {
          return "unconfirmed"
        }
        accounts = Array.filter(accounts, (account) => account.id !== id)
        return "confirmed"
      })
    ),
    RevokeSecuritySession.toLayer(({ id }) =>
      Effect.sync(() => {
        if (
          signedOut ||
          !Array.some(
            sessions,
            (session) => session.id === id && !session.current
          )
        ) {
          return "unconfirmed"
        }
        sessions = Array.filter(sessions, (session) => session.id !== id)
        return "confirmed"
      })
    ),
    RevokeSecuritySessions.toLayer(({ scope }) =>
      Effect.sync(() => {
        if (signedOut) {
          return "unconfirmed"
        }
        if (scope === "all") {
          sessions = []
          signedOut = true
        } else {
          revokeOtherSessions()
        }
        return "confirmed"
      })
    )
  )
}
