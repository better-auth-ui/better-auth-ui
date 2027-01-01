import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const TeamRemovalReceipt = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  teamId: Schema.NonEmptyString,
  action: Schema.Literal("remove")
})

export const TeamRemovalResult = UiSchema.TaggedEnum({
  Removed: { receipt: TeamRemovalReceipt },
  Denied: {},
  ActiveTeam: {},
  LastTeam: {},
  Unavailable: {},
  Unconfirmed: {}
})

export class RemoveTeam extends Command.Service<RemoveTeam>()(
  "organization/RemoveTeam",
  {
    args: { organizationId: Schema.String, teamId: Schema.String },
    success: TeamRemovalResult
  }
) {}
