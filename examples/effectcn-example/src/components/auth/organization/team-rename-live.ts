import { Effect, Option, Redacted, Schema } from "effect"
import {
  submitTeamName,
  TeamCreationReceipt,
  validTeamScopeId
} from "./team-create-commands"
import { RenameTeam, TeamRenameResult } from "./team-rename-commands"

const exact = { onExcessProperty: "error" } as const
const decodeReceipt = Schema.decodeUnknownOption(TeamCreationReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)

export const teamRenameLiveLayer = () =>
  RenameTeam.toLayer(({ organizationId, teamId, name: draft }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const name = submitTeamName(Redacted.value(draft))
        if (
          !validTeamScopeId(organizationId) ||
          !validTeamScopeId(teamId) ||
          name === undefined
        )
          return TeamRenameResult.Invalid()
        const response = await fetch(
          `/api/auth/organization-settings/team-rename/${encodeURIComponent(organizationId)}/${encodeURIComponent(teamId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        const payload: unknown = await response.json()
        if (response.status === 200) {
          const decoded = decodeReceipt(payload)
          if (
            Option.isSome(decoded) &&
            decoded.value.organizationId === organizationId &&
            decoded.value.team.id === teamId &&
            decoded.value.team.name === name
          )
            return TeamRenameResult.Renamed({
              receipt: Redacted.make(decoded.value)
            })
          return TeamRenameResult.Unconfirmed()
        }
        const decoded = decodeError(payload)
        if (Option.isNone(decoded)) return TeamRenameResult.Unconfirmed()
        const { code } = decoded.value
        if (response.status === 400 && code === "INVALID_INPUT")
          return TeamRenameResult.Invalid()
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return TeamRenameResult.Denied()
        if (response.status === 503 && code === "UNAVAILABLE")
          return TeamRenameResult.Unavailable()
        return TeamRenameResult.Unconfirmed()
      },
      // The server may have written before a transport or confirmation failure.
      catch: () => TeamRenameResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )
