import {
  MutateSecuritySettings,
  ReadSecurityAccountsDetailed,
  ReadSecuritySessionsDetailed,
  type SecuritySession as SdkSession,
  type SecuritySettingsMutationOutcome,
  securitySettingsLayer
} from "@better-auth-ui/effect-ui"
import { Array, Clock, Effect, Layer, Match } from "effect"

import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  ReadSecurityAccounts,
  ReadSecuritySessions,
  RequestSecurityPasswordReset,
  RevokeSecuritySession,
  RevokeSecuritySessions,
  type SecurityMutationResult,
  type SecuritySession,
  UnlinkSecurityAccount
} from "./security/commands"

const browsers: readonly (readonly [RegExp, string])[] = [
  [/Edg(?:A|iOS)?\//u, "Edge"],
  [/OPR\//u, "Opera"],
  [/(?:Firefox|FxiOS)\//u, "Firefox"],
  [/(?:Chrome|CriOS)\//u, "Chrome"],
  [/Safari\//u, "Safari"]
]
const platforms: readonly (readonly [RegExp, string])[] = [
  [/Android/u, "Android"],
  [/iPhone|iPad|iPod/u, "iOS"],
  [/Windows NT/u, "Windows"],
  [/Macintosh|Mac OS X/u, "macOS"],
  [/Linux/u, "Linux"]
]

const dateTimeWithZone =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u
const sessionTimeFormat = new Intl.RelativeTimeFormat(undefined, {
  numeric: "auto"
})
const sessionTimeUnits = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1]
] as const

function sessionDateLabel(row: typeof SdkSession.Type, now: number): string {
  const date = dateTimeWithZone.exec(row.createdAt)?.[1]
  if (!date) return "Unknown date"

  const timestamp = Date.parse(row.createdAt)
  const midnight = new Date(`${date}T00:00:00Z`)
  // Date.parse normalizes impossible dates such as February 30.
  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(midnight.getTime()) ||
    !midnight.toISOString().startsWith(date)
  ) {
    return "Unknown date"
  }

  // The current row shows a badge instead; keep its command payload stable.
  if (row.current) return date

  const seconds = Math.floor((now - timestamp) / 1000)
  for (const [unit, threshold] of sessionTimeUnits) {
    if (seconds >= threshold) {
      return sessionTimeFormat.format(-Math.floor(seconds / threshold), unit)
    }
  }
  return sessionTimeFormat.format(0, "second")
}

function projectSession(
  row: typeof SdkSession.Type,
  now: number
): typeof SecuritySession.Type {
  const agent = row.userAgent ?? ""
  const browser =
    browsers.find(([pattern]) => pattern.test(agent))?.[1] ?? "Unknown browser"
  const os = platforms.find(([pattern]) => pattern.test(agent))?.[1]
  return {
    id: row.sessionId,
    current: row.current,
    browser,
    ...(os && { os }),
    mobile: /Mobile|Android|iPhone|iPad|iPod/u.test(agent),
    createdLabel: sessionDateLabel(row, now)
  }
}

type ViewCommands =
  | ReadSecurityAccounts
  | ReadSecuritySessions
  | ChangeSecurityPassword
  | RequestSecurityPasswordReset
  | LinkSecurityAccount
  | UnlinkSecurityAccount
  | RevokeSecuritySession
  | RevokeSecuritySessions

type SecurityViewOptions = {
  readonly fetch?: (path: string, init: RequestInit) => Promise<Response>
}

function mutationResult(
  outcome: typeof SecuritySettingsMutationOutcome.Type
): typeof SecurityMutationResult.Type {
  if (outcome === "confirmed" || outcome === "reauthentication-required") {
    return outcome
  }
  return "unconfirmed"
}

/** Installable view command layer for a host that serves the same-origin Security SDK route. */
export function securityViewLayer(
  options: SecurityViewOptions = {}
): Layer.Layer<ViewCommands> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const readAccounts = yield* ReadSecurityAccountsDetailed
      const readSessions = yield* ReadSecuritySessionsDetailed
      const mutate = yield* MutateSecuritySettings

      return Layer.mergeAll(
        ReadSecurityAccounts.toLayer(() =>
          readAccounts({}).pipe(
            Effect.map(
              Match.valueTags({
                Loaded: ({ email, linkedAccounts }) => ({
                  _tag: "Loaded" as const,
                  email,
                  accounts: Array.map(
                    linkedAccounts,
                    ({ accountId, providerId }) => ({
                      id: accountId,
                      providerId
                    })
                  )
                }),
                Unavailable: () => ({ _tag: "Unavailable" }) as const,
                ReauthenticationRequired: () =>
                  ({ _tag: "ReauthenticationRequired" }) as const
              })
            )
          )
        ),
        ReadSecuritySessions.toLayer(() =>
          Effect.gen(function* () {
            const result = yield* readSessions({})
            const { _tag: tag } = result
            if (tag !== "Loaded") return result

            const now = yield* Clock.currentTimeMillis
            return {
              _tag: "Loaded" as const,
              sessions: Array.map(result.sessions, (row) =>
                projectSession(row, now)
              )
            }
          })
        ),
        ChangeSecurityPassword.toLayer(({ currentPassword, newPassword }) =>
          mutate({
            operation: { _tag: "Password", currentPassword, newPassword }
          }).pipe(
            Effect.map((outcome) =>
              outcome === "compromised" ? outcome : mutationResult(outcome)
            )
          )
        ),
        RequestSecurityPasswordReset.toLayer(({ method }) =>
          mutate({
            operation: { _tag: "Recovery", method }
          }).pipe(Effect.map(mutationResult))
        ),
        LinkSecurityAccount.toLayer(({ providerId }) =>
          mutate({
            operation: { _tag: "Link", providerId }
          }).pipe(
            Effect.map((outcome) => {
              // A JSON acknowledgement never proves a provider navigation.
              if (
                outcome === "unavailable" ||
                outcome === "reauthentication-required"
              )
                return outcome
              return "unconfirmed"
            })
          )
        ),
        UnlinkSecurityAccount.toLayer(({ id }) =>
          mutate({
            operation: { _tag: "Unlink", accountId: id }
          }).pipe(Effect.map(mutationResult))
        ),
        RevokeSecuritySession.toLayer(({ id }) =>
          mutate({
            operation: { _tag: "Revoke", sessionId: id }
          }).pipe(Effect.map(mutationResult))
        ),
        RevokeSecuritySessions.toLayer(({ scope }) =>
          mutate({
            operation:
              scope === "all" ? { _tag: "RevokeAll" } : { _tag: "RevokeOthers" }
          }).pipe(Effect.map(mutationResult))
        )
      )
    })
  ).pipe(Layer.provide(securitySettingsLayer(options.fetch)))
}
