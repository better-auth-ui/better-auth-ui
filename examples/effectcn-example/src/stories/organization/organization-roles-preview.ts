import {
  AuthSettings,
  organizationPlugin,
  readOrganizationOptions
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  DynamicRoleResult,
  ReadDynamicRoleCatalogue
} from "../../components/auth/organization/dynamic-role-commands"
import {
  CreateDynamicRole,
  DynamicRoleCreateResult,
  DynamicRoleOptionsResult,
  type DynamicRolePermission,
  permissionCount,
  ReadDynamicRoleOptions
} from "../../components/auth/organization/dynamic-role-create-commands"
import {
  DeleteDynamicRole,
  DynamicRoleDeleteOptionsResult,
  DynamicRoleDeleteResult,
  ReadDynamicRoleDeleteOptions
} from "../../components/auth/organization/dynamic-role-delete-commands"
import {
  DynamicRoleDetailResult,
  DynamicRoleUpdateResult,
  ReadDynamicRoleDetail,
  UpdateDynamicRole
} from "../../components/auth/organization/dynamic-role-edit-commands"
import { OrganizationRoles } from "../../components/auth/organization/organization-roles"
import { renderPreviewCanvas } from "./preview-canvas"

const organizationId = "organization-roles-preview"
const sampleCatalogue = [
  { id: "billing-role", role: "billing", permissionCount: 2 },
  { id: "support-role", role: "support", permissionCount: 2 }
]

// Billing models a referenced role in this synthetic organization.
const isReferenced = (roleId: string) => roleId === "billing-role"

export function renderOrganizationRolesPreview(
  state: "catalogue" | "empty" | "denied" = "catalogue"
) {
  let roles = state === "empty" ? [] : sampleCatalogue
  let nextId = 0
  const permissions: typeof DynamicRolePermission.Type = {
    invitation: ["create", "cancel"],
    ac: ["read"]
  }
  const assigned = new Map<string, typeof DynamicRolePermission.Type>([
    ["billing-role", { ac: ["read"], member: ["update"] }],
    ["support-role", { invitation: ["create", "cancel"] }]
  ])
  const mayGrant = (grants: typeof DynamicRolePermission.Type) =>
    Object.entries(grants).every(
      ([resource, actions]) =>
        Object.hasOwn(permissions, resource) &&
        actions.every((action) => permissions[resource]?.includes(action))
    )
  const command = ReadDynamicRoleCatalogue.toLayer(
    ({ organizationId: requested }) =>
      Effect.sync(() =>
        requested !== organizationId || state === "denied"
          ? DynamicRoleResult.Denied()
          : DynamicRoleResult.Loaded({
              catalogue: Redacted.make({
                organizationId,
                roles
              })
            })
      )
  )
  const options = ReadDynamicRoleOptions.toLayer(
    ({ organizationId: requested }) =>
      Effect.succeed(
        requested === organizationId && state !== "denied"
          ? DynamicRoleOptionsResult.Loaded({
              options: Redacted.make({ organizationId, permissions })
            })
          : DynamicRoleOptionsResult.Denied()
      )
  )
  const create = CreateDynamicRole.toLayer(
    ({ organizationId: requested, draft }) =>
      Effect.sync(() => {
        const input = Redacted.value(draft)
        if (
          requested !== organizationId ||
          state === "denied" ||
          !mayGrant(input.permission)
        )
          return DynamicRoleCreateResult.Denied()
        const name = input.role.trim().toLowerCase()
        if (!name) return DynamicRoleCreateResult.Invalid()
        if (
          roles.some(({ role }) => role === name) ||
          ["owner", "admin", "member"].includes(name)
        )
          return DynamicRoleCreateResult.NameTaken()
        const role = {
          id: `preview-role-${++nextId}`,
          role: name,
          permissionCount: permissionCount(input.permission)
        }
        roles = [...roles, role]
        assigned.set(role.id, input.permission)
        return DynamicRoleCreateResult.Created({
          receipt: Redacted.make({ organizationId, role })
        })
      })
  )
  const detail = ReadDynamicRoleDetail.toLayer(
    ({ organizationId: requested, roleId }) =>
      Effect.sync(() => {
        const target = roles.find(({ id }) => id === roleId)
        if (requested !== organizationId || state === "denied" || !target)
          return DynamicRoleDetailResult.Denied()
        return DynamicRoleDetailResult.Loaded({
          detail: Redacted.make({
            organizationId,
            role: {
              id: roleId,
              role: target.role,
              permission: assigned.get(roleId) ?? {}
            },
            canUpdate: true,
            editablePermissions: permissions
          })
        })
      })
  )
  const edit = UpdateDynamicRole.toLayer(
    ({ organizationId: requested, roleId, permission }) =>
      Effect.sync(() => {
        const grants = Redacted.value(permission)
        if (
          requested !== organizationId ||
          state === "denied" ||
          !roles.some(({ id }) => id === roleId) ||
          !mayGrant(grants)
        )
          return DynamicRoleUpdateResult.Denied()
        assigned.set(roleId, grants)
        roles = roles.map((role) =>
          role.id === roleId
            ? {
                id: role.id,
                role: role.role,
                permissionCount: permissionCount(grants)
              }
            : role
        )
        return DynamicRoleUpdateResult.Updated({
          receipt: { organizationId, roleId, action: "update" }
        })
      })
  )
  const deleteOptions = ReadDynamicRoleDeleteOptions.toLayer(
    ({ organizationId: requested }) =>
      Effect.sync(() =>
        requested !== organizationId || state === "denied"
          ? DynamicRoleDeleteOptionsResult.Denied()
          : DynamicRoleDeleteOptionsResult.Loaded({
              options: Redacted.make({
                organizationId,
                eligibleByRoleId: Object.fromEntries(
                  roles.map(({ id }) => [id, !isReferenced(id)])
                )
              })
            })
      )
  )
  const remove = DeleteDynamicRole.toLayer(
    ({ organizationId: requested, roleId }) =>
      Effect.sync(() => {
        if (
          requested !== organizationId ||
          state === "denied" ||
          !roles.some(({ id }) => id === roleId)
        )
          return DynamicRoleDeleteResult.Denied()
        if (isReferenced(roleId)) return DynamicRoleDeleteResult.InUse()
        roles = roles.filter(({ id }) => id !== roleId)
        assigned.delete(roleId)
        return DynamicRoleDeleteResult.Deleted({
          receipt: { organizationId, roleId, action: "delete" }
        })
      })
  )
  const settings = AuthSettings.layer({
    authClient: createAuthClient(),
    plugins: [
      organizationPlugin({
        dynamicAccessControl: {
          permissions: {
            invitation: {
              label: "Invitations",
              actions: {
                create: "Send invite",
                cancel: "Cancel invitations"
              }
            },
            ac: { label: "Roles", actions: { read: "View roles" } }
          }
        }
      })
    ]
  })
  return renderPreviewCanvas(false, (root) =>
    Effect.gen(function* () {
      const configured = readOrganizationOptions(yield* AuthSettings)
        .dynamicAccessControl?.permissions
      return yield* BrowserHost.mountEffect(
        OrganizationRoles,
        {
          organizationId,
          ...(configured !== undefined && { permissions: configured })
        },
        root
      )
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          settings,
          command,
          options,
          create,
          detail,
          edit,
          deleteOptions,
          remove
        )
      )
    )
  )
}
