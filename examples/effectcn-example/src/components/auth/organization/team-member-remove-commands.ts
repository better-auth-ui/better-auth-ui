import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { validTeamScopeId } from "./team-create-commands"
import { TeamRosterScope } from "./team-roster-commands"

const target = {
  ...TeamRosterScope.fields,
  teamMemberId: Schema.NonEmptyString
}
export const TeamMemberRemoveReceipt = Schema.Struct({
  ...target,
  userId: Schema.NonEmptyString,
  action: Schema.Literal("remove")
})
export const TeamMemberRemoveResult = UiSchema.TaggedEnum({
  Removed: { receipt: Schema.Redacted(TeamMemberRemoveReceipt) },
  Denied: {},
  Unconfirmed: {}
})

export const matchesTeamMemberRemoval = (
  receipt: typeof TeamMemberRemoveReceipt.Type,
  scope: Pick<
    typeof TeamMemberRemoveReceipt.Type,
    "organizationId" | "teamId" | "teamMemberId"
  >
) =>
  receipt.organizationId === scope.organizationId &&
  receipt.teamId === scope.teamId &&
  receipt.teamMemberId === scope.teamMemberId &&
  validTeamScopeId(receipt.userId)

export class RemoveTeamMember extends Command.Service<RemoveTeamMember>()(
  "organization/RemoveTeamMember",
  { args: target, success: TeamMemberRemoveResult }
) {}
