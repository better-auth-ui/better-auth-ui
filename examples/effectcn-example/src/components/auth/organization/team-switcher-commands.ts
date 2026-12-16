import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const OrganizationUserTeams = Schema.Struct({
  organizationId: Schema.String,
  teams: Schema.Array(
    Schema.Struct({ id: Schema.NonEmptyString, name: Schema.NonEmptyString })
  )
})

export const UserTeamsResult = UiSchema.TaggedEnum({
  Loaded: { snapshot: Schema.Redacted(OrganizationUserTeams) },
  Unavailable: {},
  SignedOut: {},
  NotFound: {}
})

export class ReadOrganizationUserTeams extends Command.Service<ReadOrganizationUserTeams>()(
  "organization/ReadUserTeams",
  { args: { organizationId: Schema.String }, success: UserTeamsResult }
) {}
