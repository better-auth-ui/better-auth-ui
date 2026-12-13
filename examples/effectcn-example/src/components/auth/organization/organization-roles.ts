import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  DynamicRoleCatalogue,
  DynamicRoleResult,
  ReadDynamicRoleCatalogue
} from "./dynamic-role-commands"
import { DynamicRoleCreateAction } from "./dynamic-role-create-dialog"
import {
  DynamicRoleDeleteOptions,
  DynamicRoleDeleteOptionsResult,
  matchesDeleteOptions,
  ReadDynamicRoleDeleteOptions
} from "./dynamic-role-delete-commands"
import { DynamicRoleDeleteDialog } from "./dynamic-role-delete-dialog"
import { DynamicRoleEditDialog } from "./dynamic-role-edit-dialog"

import { DynamicRolePermissionLabels } from "./dynamic-role-permission-labels"

const props = Schema.Struct({
  organizationId: Schema.String,
  permissions: Schema.optionalKey(DynamicRolePermissionLabels)
})
export type OrganizationRolesProps = typeof props.Type

const Phase = UiSchema.TaggedEnum({
  Suspended: {},
  Loading: {},
  Ready: { catalogue: Schema.Redacted(DynamicRoleCatalogue) },
  Denied: {},
  Unavailable: {}
})
const Message = UiSchema.TaggedEnum({
  SettledRead: { revision: Schema.Int, result: DynamicRoleResult },
  SettledDeleteOptions: {
    revision: Schema.Int,
    result: DynamicRoleDeleteOptionsResult
  },
  RequestedRefresh: {},
  ReconcileCatalogue: {},
  OpenedEdit: { roleId: Schema.String },
  ClosedEdit: {},
  SavedEdit: {},
  OpenedDelete: { roleId: Schema.String },
  ClosedDelete: {},
  ConfirmedDelete: {},
  FocusRefresh: {},
  FocusedRefresh: {},
  ChangedVisibility: { visible: Schema.Boolean }
})
const model = Schema.Struct({
  revision: Schema.Int,
  phase: Phase,
  reconcileAfterLoad: Schema.Boolean,
  editTarget: Schema.NullOr(Schema.String),
  editSaved: Schema.Boolean,
  deleteTarget: Schema.NullOr(Schema.String),
  deleteSaved: Schema.Boolean,
  deleteOptions: Schema.NullOr(Schema.Redacted(DynamicRoleDeleteOptions))
})

const List = Html.component({
  name: "OrganizationRolesList",
  props,
  model,
  message: Message,
  restore: false
})

const refreshControl = Html.ref("DynamicRoleRefresh", "button")
const editControl = (roleId: string) =>
  Html.ref(`DynamicRoleEdit:${roleId}`, "button")
const focusRefresh = HtmlCommand.focus(refreshControl, () =>
  Message.FocusedRefresh()
)
const deleteControl = (roleId: string) =>
  Html.ref(`DynamicRoleDelete:${roleId}`, "button")
const catalogueRole = (phase: typeof Phase.Type, roleId: string) =>
  Phase.is("Ready")(phase)
    ? Redacted.value(phase.catalogue).roles.find(({ id }) => id === roleId)
    : undefined
const canDeleteRole = (
  options: typeof model.Type.deleteOptions,
  roleId: string
) => {
  if (options === null) return false
  const { eligibleByRoleId } = Redacted.value(options)
  return (
    Object.hasOwn(eligibleByRoleId, roleId) && eligibleByRoleId[roleId] === true
  )
}
const loading = { phase: Phase.Loading(), deleteOptions: null }
const read = (organizationId: string, revision: number) =>
  [
    ReadDynamicRoleCatalogue.make({ organizationId }).pipe(
      Command.map((result) => Message.SettledRead({ revision, result }))
    ),
    ReadDynamicRoleDeleteOptions.make({ organizationId }).pipe(
      Command.map((result) =>
        Message.SettledDeleteOptions({ revision, result })
      )
    )
  ] as const

const removeButton = List.fragment(
  (h, roleId: string, role: string, allowed: boolean) =>
    h.button
      .ref(deleteControl(roleId))
      .attrs({
        type: "button",
        "aria-label": `Delete role ${role}`,
        "aria-haspopup": "dialog",
        title: allowed ? "Delete role" : "This role cannot be deleted"
      })
      .class(
        buttonVariants({
          size: "icon-sm",
          variant: "ghost",
          class: "text-destructive hover:text-destructive"
        })
      )
      .disabled(!allowed)
      .on("click", Message.OpenedDelete({ roleId }))
      .children(
        h.svg
          .attrs({
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "aria-hidden": "true"
          })
          .children(
            h.path.attr("d", "M3 6h18m-2 0-1 15H6L5 6m4 0V3h6v3m-5 4v7m4-7v7")
          )
      )
)

const roleTable = List.fragment(
  (
    h,
    roles: typeof DynamicRoleCatalogue.Type.roles,
    options: typeof model.Type.deleteOptions
  ) =>
    h.div
      .class(
        "min-w-0 overflow-x-auto rounded-xl border bg-card text-card-foreground"
      )
      .children(
        h.table.class("w-full caption-bottom text-sm").children(
          h.caption.class("sr-only").children("Dynamic roles"),
          h.thead.children(
            h.tr
              .class("border-b")
              .children(
                h.th
                  .attr("scope", "col")
                  .class("px-3 py-2 text-start font-medium")
                  .children("Role name"),
                h.th
                  .attr("scope", "col")
                  .class("px-3 py-2 text-end font-medium")
                  .children("Permissions")
              )
          ),
          h.tbody.children(
            roles.map(({ id, role, permissionCount }) =>
              h.tr
                .key(id)
                .class("border-b last:border-0 hover:bg-muted/50")
                .children(
                  h.th
                    .attrs({
                      scope: "row",
                      "aria-labelledby": h.id(`role:${id}`)
                    })
                    .class("px-3 py-2 text-start font-medium wrap-anywhere")
                    .children(
                      h.button
                        .ref(editControl(id))
                        .attrs({
                          type: "button",
                          "aria-label": `View permissions for ${role}`,
                          "aria-haspopup": "dialog"
                        })
                        .class(
                          buttonVariants({
                            size: "sm",
                            variant: "link",
                            class:
                              "text-start wrap-anywhere whitespace-normal underline"
                          })
                        )
                        .on("click", Message.OpenedEdit({ roleId: id }))
                        .children(h.span.id(h.id(`role:${id}`)).children(role))
                    ),
                  h.td
                    .class(
                      "px-3 py-2 text-end text-muted-foreground tabular-nums"
                    )
                    .children(
                      h.div
                        .class("flex items-center justify-end gap-1.5")
                        .children(
                          String(permissionCount),
                          options !== null &&
                            removeButton(
                              h,
                              id,
                              role,
                              canDeleteRole(options, id)
                            )
                        )
                    )
                )
            )
          )
        )
      )
)

const catalogueBody = List.fragment(
  (h, phase: typeof Phase.Type, options: typeof model.Type.deleteOptions) =>
    Phase.match(phase, {
      Suspended: () => null,
      Loading: () =>
        h.p
          .attr("role", "status")
          .class("text-sm text-muted-foreground")
          .children("Loading dynamic roles…"),
      Denied: () =>
        h.p
          .attr("role", "alert")
          .class("text-sm")
          .children(
            "You do not have access to dynamic roles for this organization."
          ),
      Unavailable: () =>
        h.p
          .attr("role", "alert")
          .class("text-sm")
          .children("Could not load dynamic roles."),
      Ready: ({ catalogue }) => {
        const { roles } = Redacted.value(catalogue)
        if (roles.length === 0) {
          return h.p
            .attr("role", "status")
            .class("rounded-xl border px-3 py-4 text-sm text-muted-foreground")
            .children("No dynamic roles yet.")
        }
        return [
          h.p
            .attr("role", "status")
            .class("sr-only")
            .children(
              roles.length === 1
                ? "1 dynamic role."
                : `${roles.length} dynamic roles.`
            ),
          roleTable(h, roles, options)
        ]
      }
    })
)

const OrganizationRolesList = List.make({
  init: ($) =>
    $.set({
      revision: 0,
      ...loading,
      reconcileAfterLoad: false,
      editTarget: null,
      editSaved: false,
      deleteTarget: null,
      deleteSaved: false
    }).run(...read($.props.organizationId, 0)),
  subscriptions: () => [
    HtmlSubscription.onVisibility((visible) =>
      Message.ChangedVisibility({ visible })
    )
  ],
  update: {
    SettledRead: ($, { revision, result }) => {
      if (revision !== $.model.revision || !Phase.is("Loading")($.model.phase))
        return $
      const phase = DynamicRoleResult.match(result, {
        Denied: () => Phase.Denied(),
        Unavailable: () => Phase.Unavailable(),
        Loaded: ({ catalogue }) =>
          Redacted.value(catalogue).organizationId === $.props.organizationId
            ? Phase.Ready({ catalogue })
            : Phase.Unavailable()
      })
      if ($.model.reconcileAfterLoad && Phase.is("Ready")(phase)) {
        const next = revision + 1
        return $.evolve({
          revision: next,
          ...loading,
          reconcileAfterLoad: false
        }).run(...read($.props.organizationId, next))
      }
      return $.evolve({
        phase,
        reconcileAfterLoad: false,
        deleteOptions: Phase.is("Ready")(phase) ? $.model.deleteOptions : null
      })
    },
    SettledDeleteOptions: ($, { revision, result }) => {
      if (
        revision !== $.model.revision ||
        (!Phase.is("Loading")($.model.phase) &&
          !Phase.is("Ready")($.model.phase))
      )
        return $
      const current =
        DynamicRoleDeleteOptionsResult.is("Loaded")(result) &&
        matchesDeleteOptions(
          Redacted.value(result.options),
          $.props.organizationId
        )
      return $.evolve({ deleteOptions: current ? result.options : null })
    },
    RequestedRefresh: ($) => {
      if (
        Phase.is("Loading")($.model.phase) ||
        Phase.is("Suspended")($.model.phase)
      )
        return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, ...loading }).run(
        ...read($.props.organizationId, revision)
      )
    },
    ReconcileCatalogue: ($) => {
      if (Phase.is("Loading")($.model.phase))
        return $.evolve({ reconcileAfterLoad: true })
      if (!Phase.is("Ready")($.model.phase)) return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, ...loading }).run(
        ...read($.props.organizationId, revision)
      )
    },
    OpenedEdit: ($, { roleId }) =>
      $.model.editTarget === null &&
      $.model.deleteTarget === null &&
      catalogueRole($.model.phase, roleId)
        ? $.evolve({ editTarget: roleId, editSaved: false })
        : $,
    ClosedEdit: ($) => {
      const { editTarget, phase } = $.model
      if (editTarget === null) return $
      return $.evolve({ editTarget: null }).run(
        catalogueRole(phase, editTarget)
          ? HtmlCommand.focus(editControl(editTarget), () =>
              Message.FocusedRefresh()
            )
          : focusRefresh
      )
    },
    SavedEdit: ($) => {
      if ($.model.editTarget === null) return $
      const saved = $.evolve({ editTarget: null, editSaved: true }).run(
        focusRefresh
      )
      if (Phase.is("Loading")($.model.phase))
        return saved.evolve({ reconcileAfterLoad: true })
      if (!Phase.is("Ready")($.model.phase)) return saved
      const revision = $.model.revision + 1
      return saved
        .evolve({ revision, ...loading })
        .run(...read($.props.organizationId, revision))
    },
    OpenedDelete: ($, { roleId }) => {
      const { phase, deleteOptions, deleteTarget, editTarget } = $.model
      return deleteTarget === null &&
        editTarget === null &&
        catalogueRole(phase, roleId) &&
        canDeleteRole(deleteOptions, roleId)
        ? $.evolve({ deleteTarget: roleId, deleteSaved: false })
        : $
    },
    ClosedDelete: ($) => {
      const { phase, deleteTarget, deleteOptions } = $.model
      if (deleteTarget === null) return $
      const closed = $.evolve({ deleteTarget: null })
      if (!catalogueRole(phase, deleteTarget)) return closed.run(focusRefresh)
      const ref = canDeleteRole(deleteOptions, deleteTarget)
        ? deleteControl(deleteTarget)
        : editControl(deleteTarget)
      return closed.run(HtmlCommand.focus(ref, () => Message.FocusedRefresh()))
    },
    ConfirmedDelete: ($) => {
      if ($.model.deleteTarget === null) return $
      const closed = $.evolve({ deleteTarget: null, deleteSaved: true }).run(
        focusRefresh
      )
      if (Phase.is("Suspended")($.model.phase)) return closed
      const revision = $.model.revision + 1
      return closed
        .evolve({ revision, ...loading, reconcileAfterLoad: false })
        .run(...read($.props.organizationId, revision))
    },
    FocusRefresh: ($) => $.run(focusRefresh),
    FocusedRefresh: ($) => $,
    ChangedVisibility: ($, { visible }) => {
      if (!visible) {
        return $.evolve({
          phase: Phase.Suspended(),
          reconcileAfterLoad: false,
          editTarget: null,
          editSaved: false,
          deleteTarget: null,
          deleteSaved: false,
          deleteOptions: null
        }).run(
          Command.interrupt(ReadDynamicRoleCatalogue),
          Command.interrupt(ReadDynamicRoleDeleteOptions)
        )
      }
      if (!Phase.is("Suspended")($.model.phase)) return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, ...loading }).run(
        ...read($.props.organizationId, revision)
      )
    }
  },
  view: (
    h,
    { phase, editTarget, editSaved, deleteOptions, deleteTarget, deleteSaved }
  ) => {
    const dialogProps = {
      organizationId: h.props.organizationId,
      ...(h.props.permissions !== undefined && {
        permissionLabels: h.props.permissions
      })
    }
    const target =
      deleteTarget === null ? undefined : catalogueRole(phase, deleteTarget)
    return h.section
      .attr("aria-labelledby", h.id("title"))
      .class("flex min-w-0 flex-col gap-4")
      .children(
        h.div
          .class("flex flex-wrap items-start justify-between gap-3")
          .children(
            h.div
              .class("flex flex-col gap-1")
              .children(
                h.h2
                  .id(h.id("title"))
                  .class("text-lg font-semibold")
                  .children("Roles"),
                h.p
                  .class("text-sm text-muted-foreground")
                  .children(
                    "Dynamic roles for this organization. Built-in member roles are managed separately."
                  )
              ),
            h.div.class("flex flex-wrap items-start gap-2").children(
              h.button
                .ref(refreshControl)
                .attrs({
                  type: "button",
                  "aria-disabled":
                    Phase.is("Loading")(phase) || Phase.is("Suspended")(phase)
                      ? "true"
                      : undefined
                })
                .class(
                  buttonVariants({
                    size: "sm",
                    variant: "outline",
                    class: "aria-disabled:opacity-50"
                  })
                )
                .on("click", Message.RequestedRefresh())
                .children("Refresh roles"),
              !Phase.is("Suspended")(phase) &&
                DynamicRoleCreateAction(h, {
                  props: dialogProps,
                  onEmit: {
                    Reconcile: () => Message.ReconcileCatalogue(),
                    FocusFallback: () => Message.FocusRefresh()
                  }
                })
            )
          ),
        editSaved &&
          h.p
            .attr("role", "status")
            .class("text-sm")
            .children("Role permissions saved."),
        deleteSaved &&
          h.p.attr("role", "status").class("text-sm").children("Role deleted."),
        catalogueBody(h, phase, deleteOptions),
        deleteTarget !== null &&
          DynamicRoleDeleteDialog(h, {
            key: deleteTarget,
            props: {
              organizationId: h.props.organizationId,
              roleId: deleteTarget,
              roleName: target ? Redacted.make(target.role) : null,
              allowed: !!target && canDeleteRole(deleteOptions, deleteTarget)
            },
            onEmit: {
              Closed: () => Message.ClosedDelete(),
              Deleted: () => Message.ConfirmedDelete(),
              Reconcile: () => Message.ReconcileCatalogue()
            }
          }),
        editTarget !== null &&
          DynamicRoleEditDialog(h, {
            key: editTarget,
            props: {
              ...dialogProps,
              roleId: editTarget
            },
            onEmit: {
              Closed: () => Message.ClosedEdit(),
              Saved: () => Message.SavedEdit(),
              Reconcile: () => Message.ReconcileCatalogue()
            }
          })
      )
  }
})

export const OrganizationRoles = Html.component({
  name: "OrganizationRoles",
  props,
  model: Schema.Null,
  message: Schema.Never,
  restore: false
}).make({
  init: () => null,
  update: ($) => $,
  view: (h) =>
    OrganizationRolesList(h, { key: h.props.organizationId, props: h.props })
})
