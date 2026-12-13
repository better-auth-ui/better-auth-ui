import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { validTeamScopeId } from "./team-create-commands"

export const teamCandidatePageSize = 10
export const TeamMemberScope = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  teamId: Schema.NonEmptyString
})
export const TeamMemberCandidate = Schema.Struct({
  userId: Schema.NonEmptyString,
  label: Schema.NonEmptyString
})
export const TeamMemberCandidatePage = Schema.Struct({
  ...TeamMemberScope.fields,
  candidates: Schema.Array(TeamMemberCandidate),
  nextCursor: Schema.NullOr(Schema.NonEmptyString),
  teamMemberLimitReached: Schema.optionalKey(Schema.Boolean)
})
export const TeamMemberAddReceipt = Schema.Struct({
  ...TeamMemberScope.fields,
  userId: Schema.NonEmptyString,
  teamMemberId: Schema.NonEmptyString,
  action: Schema.Literal("add")
})

export function matchesCandidatePage(
  page: typeof TeamMemberCandidatePage.Type,
  scope: typeof TeamMemberScope.Type,
  after: string | null
) {
  if (
    page.organizationId !== scope.organizationId ||
    page.teamId !== scope.teamId ||
    page.candidates.length > teamCandidatePageSize
  )
    return false
  let previous = after ?? ""
  for (const { userId } of page.candidates) {
    if (!validTeamScopeId(userId) || userId <= previous) return false
    previous = userId
  }
  return (
    page.nextCursor === null ||
    (page.candidates.length > 0 && page.nextCursor === previous)
  )
}

export const TeamMemberCandidatesResult = UiSchema.TaggedEnum({
  Loaded: { page: Schema.Redacted(TeamMemberCandidatePage) },
  Denied: {},
  Unavailable: {}
})
export const TeamMemberAddResult = UiSchema.TaggedEnum({
  Added: { receipt: Schema.Redacted(TeamMemberAddReceipt) },
  Denied: {},
  Unavailable: {},
  LimitReached: {},
  Unconfirmed: {}
})

export class ReadTeamMemberCandidates extends Command.Service<ReadTeamMemberCandidates>()(
  "organization/ReadTeamMemberCandidates",
  {
    args: {
      ...TeamMemberScope.fields,
      after: Schema.NullOr(Schema.NonEmptyString)
    },
    success: TeamMemberCandidatesResult
  }
) {}

export class AddTeamMember extends Command.Service<AddTeamMember>()(
  "organization/AddTeamMember",
  {
    args: { ...TeamMemberScope.fields, userId: Schema.NonEmptyString },
    success: TeamMemberAddResult
  }
) {}
