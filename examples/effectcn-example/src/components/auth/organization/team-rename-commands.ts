import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { TeamCreationReceipt } from "./team-create-commands"

export const TeamRenameResult = UiSchema.TaggedEnum({
  Renamed: { receipt: Schema.Redacted(TeamCreationReceipt) },
  Invalid: {},
  Denied: {},
  Unavailable: {},
  Unconfirmed: {}
})

export class RenameTeam extends Command.Service<RenameTeam>()(
  "organization/RenameTeam",
  {
    args: {
      organizationId: Schema.String,
      teamId: Schema.String,
      name: Schema.Redacted(Schema.String)
    },
    success: TeamRenameResult
  }
) {}
