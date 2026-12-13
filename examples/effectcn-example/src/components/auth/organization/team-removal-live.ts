import { Effect, Option, Schema } from "effect"
import { validTeamScopeId } from "./team-create-commands"
import {
  RemoveTeam,
  TeamRemovalReceipt,
  TeamRemovalResult
} from "./team-removal-commands"

const exact = { onExcessProperty: "error" } as const
const decodeReceipt = Schema.decodeUnknownOption(TeamRemovalReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)
const decodeActiveSelection = Schema.decodeUnknownOption(
  Schema.Struct({
    session: Schema.Struct({
      activeTeamId: Schema.NullOr(Schema.String),
      userId: Schema.String
    }),
    user: Schema.Struct({ id: Schema.String })
  })
)

async function isActiveTeam(teamId: string, signal: AbortSignal) {
  // The fixture returns the same FORBIDDEN code for an active team and other
  // authorization failures. Diagnose the current selection only after rejection.
  try {
    const session = await fetch(
      "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
      {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal
      }
    )
    if (!session.ok) return false
    const current = decodeActiveSelection(await session.json())
    return (
      Option.isSome(current) &&
      current.value.session.userId === current.value.user.id &&
      current.value.session.activeTeamId === teamId
    )
  } catch {
    return false
  }
}

export const teamRemovalLiveLayer = () =>
  RemoveTeam.toLayer(({ organizationId, teamId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validTeamScopeId(organizationId) || !validTeamScopeId(teamId))
          return TeamRemovalResult.Denied()
        const response = await fetch(
          `/api/auth/organization-settings/team-removal/${encodeURIComponent(organizationId)}/${encodeURIComponent(teamId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        const payload: unknown = await response.json()
        if (response.status === 200) {
          const receipt = decodeReceipt(payload)
          return Option.isSome(receipt) &&
            receipt.value.organizationId === organizationId &&
            receipt.value.teamId === teamId
            ? TeamRemovalResult.Removed({ receipt: receipt.value })
            : TeamRemovalResult.Unconfirmed()
        }
        const error = decodeError(payload)
        if (Option.isNone(error)) return TeamRemovalResult.Unconfirmed()
        const { code } = error.value
        if (response.status === 403 && code === "FORBIDDEN") {
          return (await isActiveTeam(teamId, signal))
            ? TeamRemovalResult.ActiveTeam()
            : TeamRemovalResult.Denied()
        }
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return TeamRemovalResult.Denied()
        if (response.status === 409 && code === "LAST_TEAM")
          return TeamRemovalResult.LastTeam()
        if (
          (response.status === 400 && code === "INVALID_INPUT") ||
          (response.status === 503 && code === "UNAVAILABLE")
        )
          return TeamRemovalResult.Unavailable()
        return TeamRemovalResult.Unconfirmed()
      },
      // A transport failure can follow a committed delete. Do not repeat the POST.
      catch: () => TeamRemovalResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )
