import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const TeamRosterScope = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  teamId: Schema.NonEmptyString
})

export const TeamRoster = Schema.Struct({
  ...TeamRosterScope.fields,
  members: Schema.Array(
    Schema.Struct({ id: Schema.NonEmptyString, label: Schema.NonEmptyString })
  )
})

export const TeamRosterResult = UiSchema.TaggedEnum({
  Loaded: { roster: Schema.Redacted(TeamRoster) },
  Denied: {},
  Unavailable: {}
})

export class ReadTeamRoster extends Command.Service<ReadTeamRoster>()(
  "organization/ReadTeamRoster",
  { args: TeamRosterScope.fields, success: TeamRosterResult }
) {}
