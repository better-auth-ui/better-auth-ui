import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const TeamCreationReceipt = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  team: Schema.Struct({
    id: Schema.NonEmptyString,
    name: Schema.NonEmptyString
  })
})

export const TeamCreateResult = UiSchema.TaggedEnum({
  Created: { receipt: Schema.Redacted(TeamCreationReceipt) },
  Invalid: {},
  Denied: {},
  LimitReached: {},
  Unavailable: {},
  Unconfirmed: {}
})

export const validTeamScopeId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export function submitTeamName(draft: string) {
  const name = draft.trim()
  if (
    !name ||
    new TextEncoder().encode(JSON.stringify({ name })).byteLength > 4096
  )
    return undefined
  return name
}

export class CreateTeam extends Command.Service<CreateTeam>()(
  "organization/CreateTeam",
  {
    args: {
      organizationId: Schema.String,
      name: Schema.Redacted(Schema.String)
    },
    success: TeamCreateResult
  }
) {}
