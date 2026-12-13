import { Effect, Option, Redacted, Schema } from "effect"
import {
  ReadTeamRoster,
  TeamRoster,
  TeamRosterResult
} from "./team-roster-commands"

const validId = /^[\w-]{1,128}$/u
const decodeRoster = Schema.decodeUnknownOption(TeamRoster, {
  onExcessProperty: "error"
})

export const teamRosterLiveLayer = () =>
  ReadTeamRoster.toLayer(({ organizationId, teamId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validId.test(organizationId) || !validId.test(teamId))
          return TeamRosterResult.Denied()
        const response = await fetch(
          `/api/auth/organization-settings/team-roster/${encodeURIComponent(organizationId)}/${encodeURIComponent(teamId)}`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        if ([401, 403, 404].includes(response.status))
          return TeamRosterResult.Denied()
        if (response.status !== 200) return TeamRosterResult.Unavailable()
        const decoded = decodeRoster(await response.json())
        if (
          Option.isNone(decoded) ||
          decoded.value.organizationId !== organizationId ||
          decoded.value.teamId !== teamId
        ) {
          return TeamRosterResult.Unavailable()
        }
        const { members } = decoded.value
        if (new Set(members.map(({ id }) => id)).size !== members.length)
          return TeamRosterResult.Unavailable()
        return TeamRosterResult.Loaded({ roster: Redacted.make(decoded.value) })
      },
      catch: () => TeamRosterResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )
