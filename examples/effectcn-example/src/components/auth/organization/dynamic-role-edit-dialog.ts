import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import {
  DynamicRoleGrant,
  type DynamicRolePermission
} from "./dynamic-role-create-commands"
import {
  DynamicRoleDetail,
  DynamicRoleDetailResult,
  DynamicRoleEditScope,
  DynamicRoleUpdateResult,
  matchesDynamicRoleDetail,
  matchesDynamicRoleUpdate,
  ReadDynamicRoleDetail,
  UpdateDynamicRole
} from "./dynamic-role-edit-commands"

import {
  DynamicRolePermissionLabels,
  grantLabel,
  permissionGroups
} from "./dynamic-role-permission-labels"

const RefreshReason = Schema.Literals([
  "opened",
  "denied",
  "rejected",
  "unconfirmed"
])
const Detail = Schema.Redacted(DynamicRoleDetail)
const Phase = UiSchema.TaggedEnum({
  Loading: { reason: RefreshReason },
  Denied: { reason: RefreshReason },
  Unavailable: { reason: RefreshReason },
  ReadOnly: { detail: Detail, reason: RefreshReason },
  Editing: {
    detail: Detail,
    selected: Schema.Redacted(Schema.Array(DynamicRoleGrant)),
    acknowledged: Schema.Boolean,
    clearRequested: Schema.Boolean
  },
  Pending: {}
})
const Message = UiSchema.TaggedEnum({
  ReadSettled: { result: DynamicRoleDetailResult },
  ToggledGrant: { ...DynamicRoleGrant.fields, checked: Schema.Boolean },
  Acknowledged: { checked: Schema.Boolean },
  ClearRequested: {},
  Submitted: {},
  Settled: { result: DynamicRoleUpdateResult },
  Dismissed: {}
})
const Event = UiSchema.TaggedEnum({ Closed: {}, Saved: {}, Reconcile: {} })
const Editor = Html.component({
  name: "DynamicRoleEditor",
  props: Schema.Struct({
    ...DynamicRoleEditScope.fields,
    permissionLabels: Schema.optionalKey(DynamicRolePermissionLabels)
  }),
  model: Phase,
  message: Message,
  events: Event,
  restore: false
})

type Grant = typeof DynamicRoleGrant.Type
type Permission = typeof DynamicRolePermission.Type
const grantsOf = (permission: Permission): Grant[] =>
  Object.entries(permission).flatMap(([resource, actions]) =>
    actions.map((action) => ({ resource, action }))
  )
const sameGrant = (a: Grant, b: Grant) =>
  a.resource === b.resource && a.action === b.action
const offered = (permission: Permission, { resource, action }: Grant) =>
  Object.hasOwn(permission, resource) &&
  permission[resource]?.includes(action) === true
const unavailableGrants = (roleDetail: typeof DynamicRoleDetail.Type) => {
  const choices = roleDetail.editablePermissions ?? {}
  return grantsOf(roleDetail.role.permission).filter(
    (grant) => !offered(choices, grant)
  )
}
const canSave = (
  phase: Extract<typeof Phase.Type, { readonly _tag: "Editing" }>
) => {
  const roleDetail = Redacted.value(phase.detail)
  return (
    (phase.acknowledged || unavailableGrants(roleDetail).length === 0) &&
    (phase.clearRequested ||
      Redacted.value(phase.selected).length > 0 ||
      grantsOf(roleDetail.role.permission).length === 0)
  )
}
const read = (scope: typeof DynamicRoleEditScope.Type) =>
  ReadDynamicRoleDetail.make({
    organizationId: scope.organizationId,
    roleId: scope.roleId
  }).pipe(Command.map((result) => Message.ReadSettled({ result })))
const label = ({ resource, action }: Grant) => `${resource}: ${action}`

const savedPermissions = Editor.fragment((h, permission: Permission) => {
  const grants = grantsOf(permission)
  if (grants.length === 0)
    return h.p
      .class("text-sm text-muted-foreground")
      .children("No permissions assigned.")
  return h.ul
    .attr("aria-label", "Assigned permissions")
    .class("grid gap-1 text-sm")
    .children(
      grants.map((grant) =>
        h.li
          .key(label(grant))
          .children(
            grantLabel(h.props.permissionLabels, grant.resource, grant.action)
          )
      )
    )
})

const permissionChoices = Editor.fragment(
  (h, choices: Permission, selected: readonly Grant[]) => {
    const groups = permissionGroups(choices, h.props.permissionLabels)
    if (groups.length === 0)
      return h.p
        .class("text-sm text-muted-foreground")
        .children("No permission grants are available to delegate.")
    return h.div.class("grid gap-3").children(
      groups.map(({ resource, resourceLabel, actions }) =>
        h.fieldset
          .key(resource)
          .class("grid gap-2 rounded-md border px-3 py-2")
          .children(
            h.legend.class("px-1 text-sm font-medium").children(resourceLabel),
            actions.map(({ action, display }) =>
              h.label
                .key(action)
                .class("flex items-center gap-2 text-sm")
                .children(
                  h.input
                    .attrs({
                      type: "checkbox",
                      "aria-label": `${resourceLabel}: ${display}`
                    })
                    .class("size-4 accent-primary")
                    .checked(
                      selected.some((grant) =>
                        sameGrant(grant, { resource, action })
                      )
                    )
                    .on("change", ({ checked }) =>
                      Message.ToggledGrant({ resource, action, checked })
                    ),
                  display
                )
            )
          )
      )
    )
  }
)

const removalAcknowledgment = Editor.fragment(
  (h, grants: readonly Grant[], acknowledged: boolean) =>
    grants.length > 0 &&
    h.div.class("grid gap-2 rounded-md border p-3 text-sm").children(
      h.p.children(
        "You cannot delegate these saved grants. Saving will remove them:"
      ),
      h.ul
        .attr("aria-label", "Grants that will be removed")
        .class("grid gap-1")
        .children(
          grants.map((grant) =>
            h.li
              .key(label(grant))
              .children(
                grantLabel(
                  h.props.permissionLabels,
                  grant.resource,
                  grant.action
                )
              )
          )
        ),
      h.label.class("flex items-center gap-2 font-medium").children(
        h.input
          .attr("type", "checkbox")
          .class("size-4 accent-primary")
          .checked(acknowledged)
          .on("change", ({ checked }) => Message.Acknowledged({ checked })),
        "Remove unavailable grants on save"
      )
    )
)

const editingPermissions = Editor.fragment(
  (h, phase: Extract<typeof Phase.Type, { readonly _tag: "Editing" }>) => {
    const roleDetail = Redacted.value(phase.detail)
    return h.div.class("grid gap-3").children(
      permissionChoices(
        h,
        roleDetail.editablePermissions ?? {},
        Redacted.value(phase.selected)
      ),
      removalAcknowledgment(
        h,
        unavailableGrants(roleDetail),
        phase.acknowledged
      ),
      h.button
        .attr("type", "button")
        .class(
          buttonVariants({
            size: "sm",
            variant: "outline",
            class: "justify-self-start"
          })
        )
        .on("click", Message.ClearRequested())
        .children("Clear grants"),
      phase.clearRequested &&
        h.p
          .attr("role", "status")
          .class("text-sm")
          .children("Saving will clear all permissions.")
    )
  }
)

const readFeedback = {
  opened: "You can view this role but cannot edit its permissions.",
  denied:
    "The update was denied. The latest readable permissions are shown below.",
  rejected:
    "Could not save changes. The latest readable permissions are shown below.",
  unconfirmed:
    "Could not confirm the update. The latest readable permissions were checked without retrying."
}
const phaseBody = Editor.fragment((h, phase: typeof Phase.Type) =>
  Phase.match(phase, {
    Loading: () =>
      h.p.attr("role", "status").children("Loading role permissions…"),
    Denied: ({ reason }) =>
      h.div
        .class("grid gap-2")
        .children(
          h.p
            .attr("role", "alert")
            .children("You no longer have access to this role’s permissions."),
          reason === "unconfirmed" &&
            h.p
              .attr("role", "status")
              .children("Could not confirm the update. No update was retried.")
        ),
    Unavailable: ({ reason }) =>
      h.p
        .attr("role", "alert")
        .children(
          reason === "unconfirmed"
            ? "Could not confirm the update or load the latest permissions. No update was retried."
            : "Could not load role permissions."
        ),
    Pending: () =>
      h.p.attr("role", "status").children("Saving role permissions…"),
    ReadOnly: ({ detail, reason }) =>
      h.div.class("grid gap-3").children(
        h.p
          .attr("role", reason === "opened" ? "status" : "alert")
          .class("text-sm")
          .children(readFeedback[reason]),
        savedPermissions(h, Redacted.value(detail).role.permission)
      ),
    Editing: () => Phase.is("Editing")(phase) && editingPermissions(h, phase)
  })
)

export const DynamicRoleEditDialog = Editor.make({
  init: ($) => $.set(Phase.Loading({ reason: "opened" })).run(read($.props)),
  update: {
    ReadSettled: ($, { result }) => {
      if (!Phase.is("Loading")($.model)) return $
      const { reason } = $.model
      return DynamicRoleDetailResult.match(result, {
        Denied: () => {
          const denied = $.set(Phase.Denied({ reason }))
          return reason === "opened" ? denied.emit(Event.Reconcile()) : denied
        },
        Unavailable: () => $.set(Phase.Unavailable({ reason })),
        Loaded: ({ detail }) => {
          const value = Redacted.value(detail)
          if (!matchesDynamicRoleDetail(value, $.props))
            return $.set(Phase.Unavailable({ reason }))
          const choices = value.editablePermissions
          if (reason !== "opened" || !value.canUpdate || choices === undefined)
            return $.set(Phase.ReadOnly({ detail, reason }))
          const selected = grantsOf(value.role.permission).filter((grant) =>
            offered(choices, grant)
          )
          return $.set(
            Phase.Editing({
              detail,
              selected: Redacted.make(selected),
              acknowledged: false,
              clearRequested: false
            })
          )
        }
      })
    },
    ToggledGrant: ($, { resource, action, checked }) => {
      if (!Phase.is("Editing")($.model)) return $
      const grant = { resource, action }
      const choices = Redacted.value($.model.detail).editablePermissions
      if (!choices || !offered(choices, grant)) return $
      const retained = Redacted.value($.model.selected).filter(
        (row) => !sameGrant(row, grant)
      )
      return $.set(
        Phase.Editing({
          ...$.model,
          selected: Redacted.make(checked ? [...retained, grant] : retained),
          acknowledged: false,
          clearRequested: false
        })
      )
    },
    Acknowledged: ($, { checked }) =>
      Phase.is("Editing")($.model)
        ? $.set(Phase.Editing({ ...$.model, acknowledged: checked }))
        : $,
    ClearRequested: ($) =>
      Phase.is("Editing")($.model)
        ? $.set(
            Phase.Editing({
              ...$.model,
              selected: Redacted.make([]),
              acknowledged: false,
              clearRequested: true
            })
          )
        : $,
    Submitted: ($) => {
      if (!Phase.is("Editing")($.model) || !canSave($.model)) return $
      const choices = Redacted.value($.model.detail).editablePermissions
      const selected = Redacted.value($.model.selected)
      if (!choices || !selected.every((grant) => offered(choices, grant)))
        return $
      const permission = Object.fromEntries(
        Object.keys(choices).flatMap((resource) => {
          const actions = selected
            .filter((grant) => grant.resource === resource)
            .map((grant) => grant.action)
          return actions.length > 0 ? [[resource, actions]] : []
        })
      )
      return $.set(Phase.Pending()).run(
        UpdateDynamicRole.make({
          organizationId: $.props.organizationId,
          roleId: $.props.roleId,
          permission: Redacted.make(permission)
        }).pipe(Command.map((result) => Message.Settled({ result })))
      )
    },
    Settled: ($, { result }) => {
      if (!Phase.is("Pending")($.model)) return $
      const reconcile = (reason: typeof RefreshReason.Type) =>
        $.set(Phase.Loading({ reason }))
          .run(read($.props))
          .emit(Event.Reconcile())
      return DynamicRoleUpdateResult.match(result, {
        Updated: ({ receipt }) =>
          matchesDynamicRoleUpdate(receipt, $.props)
            ? $.emit(Event.Saved())
            : reconcile("unconfirmed"),
        Denied: () => reconcile("denied"),
        Rejected: () => reconcile("rejected"),
        Unconfirmed: () => reconcile("unconfirmed")
      })
    },
    Dismissed: ($) =>
      Phase.is("Pending")($.model) ? $ : $.emit(Event.Closed())
  },
  view: (h, phase) => {
    const pending = Phase.is("Pending")(phase)
    const editing = Phase.is("Editing")(phase)
    const role =
      editing || Phase.is("ReadOnly")(phase)
        ? Redacted.value(phase.detail).role
        : undefined
    return h.dialog
      .modal(true)
      .attr("aria-labelledby", h.id("title"))
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Dismissed(), { preventDefault: "always" })
      .children(
        h.form
          .attrs({
            "aria-labelledby": h.id("title"),
            "aria-busy": pending ? "true" : undefined
          })
          .class("grid min-w-0 gap-4")
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.h2
              .id(h.id("title"))
              .class("font-medium")
              .children("Role permissions"),
            role &&
              h.div
                .class("grid gap-2")
                .children(
                  h.label
                    .attr("for", h.id("name"))
                    .class("text-sm font-medium")
                    .children("Role name"),
                  h.input
                    .id(h.id("name"))
                    .attrs({ type: "text", readonly: "" })
                    .class(inputVariants())
                    .value(role.role)
                ),
            phaseBody(h, phase),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              editing &&
                h.button
                  .attr("type", "submit")
                  .class(buttonVariants())
                  .disabled(!canSave(phase))
                  .children("Save changes")
            )
          )
      )
  }
})
