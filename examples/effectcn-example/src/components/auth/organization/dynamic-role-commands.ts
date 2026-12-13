import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const DynamicRoleRow = Schema.Struct({
  id: Schema.NonEmptyString,
  role: Schema.NonEmptyString,
  permissionCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
})
export const DynamicRoleCatalogue = Schema.Struct({
  organizationId: Schema.NonEmptyString,
  roles: Schema.Array(DynamicRoleRow)
})

export const DynamicRoleResult = UiSchema.TaggedEnum({
  Loaded: { catalogue: Schema.Redacted(DynamicRoleCatalogue) },
  Denied: {},
  Unavailable: {}
})

export class ReadDynamicRoleCatalogue extends Command.Service<ReadDynamicRoleCatalogue>()(
  "organization/ReadDynamicRoleCatalogue",
  { args: { organizationId: Schema.String }, success: DynamicRoleResult }
) {}
