import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { validRoleScopeId } from "./dynamic-role-create-commands"

const organization = { organizationId: Schema.String }
export const DynamicRoleDeleteScope = Schema.Struct({
  ...organization,
  roleId: Schema.String
})
export const DynamicRoleDeleteOptions = Schema.Struct({
  ...organization,
  eligibleByRoleId: Schema.Record(Schema.String, Schema.Boolean)
})
export const DynamicRoleDeleteReceipt = Schema.Struct({
  ...DynamicRoleDeleteScope.fields,
  action: Schema.Literal("delete")
})

export const matchesDeleteOptions = (
  options: typeof DynamicRoleDeleteOptions.Type,
  organizationId: string
) =>
  options.organizationId === organizationId &&
  Object.keys(options.eligibleByRoleId).every((id) => validRoleScopeId.test(id))
export const matchesDeleteReceipt = (
  receipt: typeof DynamicRoleDeleteReceipt.Type,
  scope: typeof DynamicRoleDeleteScope.Type
) =>
  receipt.organizationId === scope.organizationId &&
  receipt.roleId === scope.roleId

export const DynamicRoleDeleteOptionsResult = UiSchema.TaggedEnum({
  Loaded: { options: Schema.Redacted(DynamicRoleDeleteOptions) },
  Denied: {},
  Unavailable: {}
})
export const DynamicRoleDeleteResult = UiSchema.TaggedEnum({
  Deleted: { receipt: DynamicRoleDeleteReceipt },
  InUse: {},
  Denied: {},
  Unavailable: {},
  Unconfirmed: {}
})

export class ReadDynamicRoleDeleteOptions extends Command.Service<ReadDynamicRoleDeleteOptions>()(
  "organization/ReadDynamicRoleDeleteOptions",
  { args: organization, success: DynamicRoleDeleteOptionsResult }
) {}
export class DeleteDynamicRole extends Command.Service<DeleteDynamicRole>()(
  "organization/DeleteDynamicRole",
  { args: DynamicRoleDeleteScope.fields, success: DynamicRoleDeleteResult }
) {}
