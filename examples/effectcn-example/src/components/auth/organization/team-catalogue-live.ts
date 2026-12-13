import { Effect, Layer, Option, Redacted, Schema } from "effect"
import {
  ReadTeamCatalogue,
  TeamCatalogue,
  TeamCatalogueResult
} from "./team-catalogue-commands"
import { teamCreateLiveLayer } from "./team-create-live"
import { teamMemberAddLiveLayer } from "./team-member-add-live"
import { teamMemberRemoveLiveLayer } from "./team-member-remove-live"
import { teamRemovalLiveLayer } from "./team-removal-live"
import { teamRenameLiveLayer } from "./team-rename-live"
import { teamRosterLiveLayer } from "./team-roster-live"

const validOrganizationId = /^[\w-]{1,128}$/u
const decodeResponse = Schema.decodeUnknownOption(
  Schema.Struct({
    organizationId: TeamCatalogue.fields.organizationId,
    teams: TeamCatalogue.fields.teams,
    capacity: Schema.optionalKey(
      Schema.Struct({ teamLimitReached: Schema.Boolean })
    ),
    capabilities: Schema.Struct({
      createTeam: Schema.Boolean,
      updateTeam: Schema.Boolean,
      deleteTeam: Schema.Boolean,
      addTeamMember: Schema.Boolean,
      removeTeamMember: Schema.Boolean
    })
  }),
  { onExcessProperty: "error" }
)

const teamListLiveLayer = () =>
  ReadTeamCatalogue.toLayer(({ organizationId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validOrganizationId.test(organizationId))
          return TeamCatalogueResult.Denied()
        const response = await fetch(
          `/api/auth/organization-settings/teams/${encodeURIComponent(organizationId)}`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        if ([401, 403, 404].includes(response.status))
          return TeamCatalogueResult.Denied()
        if (response.status !== 200) return TeamCatalogueResult.Unavailable()
        const decoded = decodeResponse(await response.json())
        if (
          Option.isNone(decoded) ||
          decoded.value.organizationId !== organizationId
        )
          return TeamCatalogueResult.Unavailable()
        const { teams } = decoded.value
        if (new Set(teams.map(({ id }) => id)).size !== teams.length)
          return TeamCatalogueResult.Unavailable()
        return TeamCatalogueResult.Loaded({
          catalogue: Redacted.make({
            organizationId,
            teams,
            ...(decoded.value.capacity && {
              teamLimitReached: decoded.value.capacity.teamLimitReached
            }),
            canCreateTeam: decoded.value.capabilities.createTeam,
            canUpdateTeam: decoded.value.capabilities.updateTeam,
            canDeleteTeam: decoded.value.capabilities.deleteTeam,
            canAddTeamMember: decoded.value.capabilities.addTeamMember,
            canRemoveTeamMember: decoded.value.capabilities.removeTeamMember
          })
        })
      },
      catch: () => TeamCatalogueResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )

export const teamCatalogueLiveLayer = () =>
  Layer.mergeAll(
    teamListLiveLayer(),
    teamRosterLiveLayer(),
    teamCreateLiveLayer(),
    teamRenameLiveLayer(),
    teamRemovalLiveLayer(),
    teamMemberAddLiveLayer(),
    teamMemberRemoveLiveLayer()
  )
