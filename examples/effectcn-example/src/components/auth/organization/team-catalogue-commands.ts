import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const TeamCatalogueRow = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  canListMembers: Schema.Boolean
})

export const TeamCatalogue = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  teams: Schema.Array(TeamCatalogueRow),
  canCreateTeam: Schema.Boolean,
  teamLimitReached: Schema.optionalKey(Schema.Boolean),
  canUpdateTeam: Schema.Boolean,
  canDeleteTeam: Schema.Boolean,
  canAddTeamMember: Schema.Boolean,
  canRemoveTeamMember: Schema.Boolean
})

export const TeamCatalogueResult = UiSchema.TaggedEnum({
  Loaded: { catalogue: Schema.Redacted(TeamCatalogue) },
  Denied: {},
  Unavailable: {}
})

export class ReadTeamCatalogue extends Command.Service<ReadTeamCatalogue>()(
  "organization/ReadTeamCatalogue",
  { args: { organizationId: Schema.String }, success: TeamCatalogueResult }
) {}
