import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import {
  DynamicRolePermission,
  validRoleOptions
} from "./dynamic-role-create-commands"

export const DynamicRoleEditScope = Schema.Struct({
  organizationId: Schema.String,
  roleId: Schema.String
})
export const DynamicRoleDetail = Schema.Struct({
  organizationId: Schema.String,
  role: Schema.Struct({
    id: Schema.NonEmptyString,
    role: Schema.NonEmptyString,
    permission: DynamicRolePermission
  }),
  canUpdate: Schema.Boolean,
  editablePermissions: Schema.optionalKey(DynamicRolePermission)
})
export const DynamicRoleUpdateReceipt = Schema.Struct({
  ...DynamicRoleEditScope.fields,
  action: Schema.Literal("update")
})

export const matchesDynamicRoleDetail = (
  detail: typeof DynamicRoleDetail.Type,
  scope: typeof DynamicRoleEditScope.Type
) => {
  if (
    detail.organizationId !== scope.organizationId ||
    detail.role.id !== scope.roleId
  )
    return false
  if (
    Object.values(detail.role.permission).some(
      (actions) => new Set(actions).size !== actions.length
    )
  )
    return false
  if (!detail.canUpdate) return detail.editablePermissions === undefined
  return (
    detail.editablePermissions !== undefined &&
    validRoleOptions(
      {
        organizationId: detail.organizationId,
        permissions: detail.editablePermissions
      },
      scope.organizationId
    )
  )
}

export const matchesDynamicRoleUpdate = (
  receipt: typeof DynamicRoleUpdateReceipt.Type,
  scope: typeof DynamicRoleEditScope.Type
) =>
  receipt.organizationId === scope.organizationId &&
  receipt.roleId === scope.roleId

export const DynamicRoleDetailResult = UiSchema.TaggedEnum({
  Loaded: { detail: Schema.Redacted(DynamicRoleDetail) },
  Denied: {},
  Unavailable: {}
})
export const DynamicRoleUpdateResult = UiSchema.TaggedEnum({
  Updated: { receipt: DynamicRoleUpdateReceipt },
  Denied: {},
  Rejected: {},
  Unconfirmed: {}
})

export class ReadDynamicRoleDetail extends Command.Service<ReadDynamicRoleDetail>()(
  "organization/ReadDynamicRoleDetail",
  { args: DynamicRoleEditScope.fields, success: DynamicRoleDetailResult }
) {}
export class UpdateDynamicRole extends Command.Service<UpdateDynamicRole>()(
  "organization/UpdateDynamicRole",
  {
    args: {
      ...DynamicRoleEditScope.fields,
      permission: Schema.Redacted(DynamicRolePermission)
    },
    success: DynamicRoleUpdateResult
  }
) {}
