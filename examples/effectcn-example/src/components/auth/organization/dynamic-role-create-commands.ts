import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { DynamicRoleRow } from "./dynamic-role-commands"

const scope = { organizationId: Schema.String }
export const DynamicRolePermission = Schema.Record(
  Schema.NonEmptyString,
  Schema.Array(Schema.NonEmptyString)
)
export const DynamicRoleOptions = Schema.Struct({
  ...scope,
  permissions: DynamicRolePermission
})
export const DynamicRoleGrant = Schema.Struct({
  resource: Schema.String,
  action: Schema.String
})
export const DynamicRoleDraft = Schema.Struct({
  role: Schema.String,
  permission: DynamicRolePermission
})
export const DynamicRoleReceipt = Schema.Struct({
  ...scope,
  role: DynamicRoleRow
})

export const DynamicRoleOptionsResult = UiSchema.TaggedEnum({
  Loaded: { options: Schema.Redacted(DynamicRoleOptions) },
  Denied: {},
  Unavailable: {}
})
export const DynamicRoleCreateResult = UiSchema.TaggedEnum({
  Created: { receipt: Schema.Redacted(DynamicRoleReceipt) },
  Denied: {},
  Invalid: {},
  NameTaken: {},
  LimitReached: {},
  Unavailable: {},
  Unconfirmed: {}
})

export const validRoleScopeId = /^[\w-]{1,128}$/u
const token = /^[a-z][a-z0-9_-]{0,63}$/u
export const validRoleOptions = (
  options: typeof DynamicRoleOptions.Type,
  organizationId: string
) =>
  options.organizationId === organizationId &&
  Object.entries(options.permissions).every(
    ([resource, actions]) =>
      token.test(resource) &&
      actions.length > 0 &&
      actions.every((action) => token.test(action)) &&
      new Set(actions).size === actions.length
  )

export const permissionCount = (
  permission: typeof DynamicRolePermission.Type
) =>
  Object.values(permission).reduce(
    (count, actions) => count + actions.length,
    0
  )

export const matchesDynamicRoleReceipt = (
  receipt: typeof DynamicRoleReceipt.Type,
  organizationId: string,
  draft: typeof DynamicRoleDraft.Type
) =>
  receipt.organizationId === organizationId &&
  validRoleScopeId.test(receipt.role.id) &&
  receipt.role.role === draft.role.trim().toLowerCase() &&
  receipt.role.permissionCount === permissionCount(draft.permission)

export class ReadDynamicRoleOptions extends Command.Service<ReadDynamicRoleOptions>()(
  "organization/ReadDynamicRoleOptions",
  { args: scope, success: DynamicRoleOptionsResult }
) {}

export class CreateDynamicRole extends Command.Service<CreateDynamicRole>()(
  "organization/CreateDynamicRole",
  {
    args: { ...scope, draft: Schema.Redacted(DynamicRoleDraft) },
    success: DynamicRoleCreateResult
  }
) {}
