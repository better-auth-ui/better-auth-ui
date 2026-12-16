import { Schema } from "effect"
import type { DynamicRolePermission } from "./dynamic-role-create-commands"

export const DynamicRolePermissionLabels = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    actions: Schema.optionalKey(Schema.Record(Schema.String, Schema.String))
  })
)
type Labels = typeof DynamicRolePermissionLabels.Type

const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string) =>
  record && Object.hasOwn(record, key) ? record[key] : undefined

const actionLabel = (
  labels: Labels | undefined,
  resource: string,
  action: string
) => own(own(labels, resource)?.actions, action) ?? action

export const grantLabel = (
  labels: Labels | undefined,
  resource: string,
  action: string
) =>
  `${own(labels, resource)?.label ?? resource}: ${actionLabel(labels, resource, action)}`

export const permissionGroups = (
  offered: typeof DynamicRolePermission.Type,
  labels: Labels | undefined
) =>
  Object.entries(offered).map(([resource, actions]) => ({
    resource,
    resourceLabel: own(labels, resource)?.label ?? resource,
    actions: actions.map((action) => ({
      action,
      display: actionLabel(labels, resource, action)
    }))
  }))
