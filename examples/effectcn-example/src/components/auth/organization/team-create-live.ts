import { Effect, Option, Redacted, Schema } from "effect"
import {
  CreateTeam,
  submitTeamName,
  TeamCreateResult,
  TeamCreationReceipt,
  validTeamScopeId
} from "./team-create-commands"

const exact = { onExcessProperty: "error" } as const
const decodeReceipt = Schema.decodeUnknownOption(TeamCreationReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)

export const teamCreateLiveLayer = () =>
  CreateTeam.toLayer(({ organizationId, name: draft }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const name = submitTeamName(Redacted.value(draft))
        if (!validTeamScopeId(organizationId) || name === undefined)
          return TeamCreateResult.Invalid()
        const response = await fetch(
          `/api/auth/organization-settings/team-create/${encodeURIComponent(organizationId)}`,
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
        if (response.status === 201) {
          const decoded = decodeReceipt(payload)
          if (
            Option.isSome(decoded) &&
            decoded.value.organizationId === organizationId &&
            decoded.value.team.name === name &&
            validTeamScopeId(decoded.value.team.id)
          ) {
            return TeamCreateResult.Created({
              receipt: Redacted.make(decoded.value)
            })
          }
          return TeamCreateResult.Unconfirmed()
        }
        const error = decodeError(payload)
        if (Option.isNone(error)) return TeamCreateResult.Unconfirmed()
        const { code } = error.value
        if (response.status === 400 && code === "INVALID_INPUT")
          return TeamCreateResult.Invalid()
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return TeamCreateResult.Denied()
        if (response.status === 409 && code === "TEAM_LIMIT_REACHED")
          return TeamCreateResult.LimitReached()
        if (response.status === 503 && code === "UNAVAILABLE")
          return TeamCreateResult.Unavailable()
        return TeamCreateResult.Unconfirmed()
      },
      // Losing a response does not prove the write failed. Never retry a POST here.
      catch: () => TeamCreateResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )
