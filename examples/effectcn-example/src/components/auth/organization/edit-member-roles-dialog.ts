import { Array, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { invitationRoleLabelsField } from "./invite-member-dialog"
import {
  matchesMemberRoleTarget,
  MemberRoleCapability,
  MemberRoleRead,
  MemberRoleReceipt,
  MemberRoles,
  MemberRoleTarget,
  MemberRoleUpdate,
  ReadMemberRole,
  sameMemberRoles,
  UpdateMemberRole,
  type MemberRole
} from "./member-role-commands"
import { OrganizationInvitationRoleSchema } from "./people-commands"

export const memberRoleCopy = {
  action: "Change role",
  description: "Choose the roles this member should have in the organization.",
  success: "Member role updated",
  denied: "You do not have permission to change this member’s role.",
  protected: "The last owner must keep the Owner role.",
  unconfirmed: "Could not confirm the role update."
}

const props = Schema.Struct({
  ...MemberRoleTarget.fields,
  ...invitationRoleLabelsField,
  memberName: Schema.optionalKey(Schema.String)
})
export type EditMemberRolesDialogProps = typeof props.Type
export const MemberRoleEditorEvent = UiSchema.TaggedEnum({
  UpdatedMemberRole: { receipt: MemberRoleReceipt }
})

const draft = { capability: MemberRoleCapability, selected: MemberRoles }
const Phase = UiSchema.TaggedEnum({
  Checking: {},
  Hidden: {},
  Ready: {},
  Opening: {},
  Rejected: { message: Schema.String },
  Editing: { ...draft, error: Schema.optionalKey(Schema.String) },
  Saving: draft,
  Rechecking: {}
})
const Message = UiSchema.TaggedEnum({
  SettledRoleCapability: { result: MemberRoleRead },
  OpenedEditor: {},
  DismissedEditor: {},
  RestoredEditorFocus: {},
  ChoseRole: { role: OrganizationInvitationRoleSchema },
  SubmittedRoles: {},
  SettledRoleUpdate: { result: MemberRoleUpdate }
})
const Def = Html.component({
  name: "EditMemberRolesDialog",
  props,
  model: Phase,
  message: Message,
  events: MemberRoleEditorEvent,
  restore: false
})

const trigger = Html.ref("EditMemberRoleTrigger", "button")
const fallback = Html.ref("EditMemberRoleUnavailable", "span")

const read = ({ organizationId, memberId }: typeof MemberRoleTarget.Type) =>
  ReadMemberRole.make({ organizationId, memberId }).pipe(
    Command.map((result) => Message.SettledRoleCapability({ result }))
  )

function initialSelection(capability: typeof MemberRoleCapability.Type) {
  if (capability.allowMultipleRoles) return capability.roles
  if (capability.ownerRequired) return ["owner"] as const
  return capability.roles.slice(0, 1)
}

const validSelection = ({
  capability,
  selected
}: typeof Phase.cases.Editing.Type) =>
  selected.length > 0 &&
  (capability.allowMultipleRoles || selected.length === 1) &&
  (!capability.ownerRequired || selected.includes("owner")) &&
  selected.every((role) => capability.assignableRoles.includes(role))

function roleDisabled(
  role: MemberRole,
  {
    capability,
    selected
  }: typeof Phase.cases.Editing.Type | typeof Phase.cases.Saving.Type
) {
  if (
    capability.ownerRequired &&
    (role === "owner" || !capability.allowMultipleRoles)
  )
    return true
  return (
    capability.allowMultipleRoles &&
    selected.length === 1 &&
    selected.includes(role)
  )
}

const roleLabel = (
  role: MemberRole,
  roles: EditMemberRolesDialogProps["roles"]
) =>
  (roles && Object.hasOwn(roles, role) ? roles[role] : undefined) ??
  `${role.charAt(0).toUpperCase()}${role.slice(1)}`

const pencil = Def.fragment((h) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .children(
      h.path.attr(
        "d",
        "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
      ),
      h.path.attr("d", "m15 5 4 4")
    )
)

const roleChoices = Def.fragment(
  (
    h,
    phase: typeof Phase.cases.Editing.Type | typeof Phase.cases.Saving.Type
  ) => {
    const { capability, selected } = phase
    const firstEnabled = capability.assignableRoles.find(
      (role) => !roleDisabled(role, phase)
    )
    const preferred =
      selected.find((role) => !roleDisabled(role, phase)) ?? firstEnabled
    const pending = Phase.is("Saving")(phase)
    return h.fieldset
      .class("grid gap-2")
      .disabled(pending)
      .children(
        h.legend.class("sr-only").children(memberRoleCopy.action),
        Array.map(capability.assignableRoles, (role) => {
          const checked = selected.includes(role)
          const disabled = roleDisabled(role, phase)
          return h.label
            .key(role)
            .class(
              "flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5",
              disabled && "opacity-60"
            )
            .children(
              h.span
                .class("font-medium")
                .children(roleLabel(role, h.props.roles)),
              h.input
                .attrs({
                  type: capability.allowMultipleRoles ? "checkbox" : "radio",
                  name: h.id("role"),
                  value: role,
                  checked: checked ? "" : undefined,
                  disabled: disabled ? "" : undefined,
                  autofocus: preferred === role ? "" : undefined
                })
                .class("size-4 shrink-0 accent-primary")
                .on("change", Message.ChoseRole({ role }))
            )
        }),
        capability.ownerRequired &&
          h.p
            .class("text-sm text-muted-foreground")
            .children(memberRoleCopy.protected)
      )
  }
)

export const EditMemberRolesDialog = Def.make({
  init: ($) => $.set(Phase.Checking()).run(read($.props)),
  update: {
    SettledRoleCapability: ($, { result }) => {
      const checking = Phase.is("Checking")($.model)
      const rechecking = Phase.is("Rechecking")($.model)
      if (!checking && !rechecking && !Phase.is("Opening")($.model)) return $
      if (
        !MemberRoleRead.is("Loaded")(result) ||
        !matchesMemberRoleTarget($.props, result.capability) ||
        !Schema.is(MemberRoleCapability)(result.capability)
      ) {
        if (checking) return $.set(Phase.Hidden())
        if (rechecking) {
          return $.set(Phase.Hidden()).run(
            HtmlCommand.focus(fallback, () => Message.RestoredEditorFocus())
          )
        }
        return $.set(
          Phase.Rejected({
            message: MemberRoleRead.is("Denied")(result)
              ? memberRoleCopy.denied
              : "Could not load this member’s roles."
          })
        )
      }
      if (checking) return $.set(Phase.Ready())
      if (rechecking) {
        return $.set(Phase.Ready()).run(
          HtmlCommand.focus(trigger, () => Message.RestoredEditorFocus())
        )
      }
      return $.set(
        Phase.Editing({
          capability: result.capability,
          selected: initialSelection(result.capability)
        })
      )
    },
    OpenedEditor: ($) =>
      Phase.is("Ready")($.model)
        ? $.set(Phase.Opening()).run(read($.props))
        : $,
    DismissedEditor: ($) => {
      if (Phase.is("Editing")($.model)) {
        return $.set(Phase.Ready()).run(
          HtmlCommand.focus(trigger, () => Message.RestoredEditorFocus())
        )
      }
      if (Phase.is("Rejected")($.model)) {
        return $.set(Phase.Hidden()).run(
          HtmlCommand.focus(fallback, () => Message.RestoredEditorFocus())
        )
      }
      return $
    },
    RestoredEditorFocus: ($) => $,
    ChoseRole: ($, { role }) => {
      if (
        !Phase.is("Editing")($.model) ||
        !$.model.capability.assignableRoles.includes(role) ||
        roleDisabled(role, $.model)
      )
        return $
      const { capability, selected } = $.model
      const nextSelected = capability.allowMultipleRoles
        ? selected.includes(role)
          ? Array.filter(selected, (item) => item !== role)
          : [...selected, role]
        : [role]
      return $.set(Phase.Editing({ capability, selected: nextSelected }))
    },
    SubmittedRoles: ($) => {
      if (
        !Phase.is("Editing")($.model) ||
        !validSelection($.model) ||
        sameMemberRoles($.model.capability.roles, $.model.selected)
      )
        return $
      const { capability, selected } = $.model
      const { organizationId, memberId } = $.props
      return $.set(Phase.Saving({ capability, selected })).run(
        UpdateMemberRole.make({
          organizationId,
          memberId,
          roles: selected
        }).pipe(Command.map((result) => Message.SettledRoleUpdate({ result })))
      )
    },
    SettledRoleUpdate: ($, { result }) => {
      if (!Phase.is("Saving")($.model)) return $
      if (
        MemberRoleUpdate.is("Confirmed")(result) &&
        matchesMemberRoleTarget($.props, result.receipt) &&
        sameMemberRoles($.model.selected, result.receipt.roles)
      ) {
        return $.set(Phase.Rechecking())
          .emit(
            MemberRoleEditorEvent.UpdatedMemberRole({ receipt: result.receipt })
          )
          .run(read($.props))
      }
      if (MemberRoleUpdate.is("Denied")(result))
        return $.set(Phase.Rejected({ message: memberRoleCopy.denied }))
      if (MemberRoleUpdate.is("LastOwner")(result))
        return $.set(Phase.Rejected({ message: memberRoleCopy.protected }))
      const { capability, selected } = $.model
      return $.set(
        Phase.Editing({
          capability,
          selected,
          error: memberRoleCopy.unconfirmed
        })
      )
    }
  },
  view: (h, phase) => {
    const pending = Phase.is("Saving")(phase)
    const editing = Phase.is("Editing")(phase)
    const rejected = Phase.is("Rejected")(phase)
    const opening = Phase.is("Opening")(phase)
    const canSubmit =
      editing &&
      validSelection(phase) &&
      !sameMemberRoles(phase.capability.roles, phase.selected)
    return h.div.class("flex justify-end").children(
      (Phase.is("Ready")(phase) || opening) &&
        h.button
          .ref(trigger)
          .attrs({
            type: "button",
            title: memberRoleCopy.action,
            "aria-label": memberRoleCopy.action,
            "aria-haspopup": "dialog",
            "aria-busy": opening ? "true" : undefined,
            "aria-disabled": opening ? "true" : undefined
          })
          .class(
            buttonVariants({
              variant: "ghost",
              size: "icon",
              class:
                "size-8 rounded-lg [&_svg]:size-4 dark:hover:bg-muted/50 hover:bg-muted hover:text-foreground"
            })
          )
          .on("click", Message.OpenedEditor())
          .children(pencil(h)),
      Phase.is("Hidden")(phase) &&
        h.span
          .ref(fallback)
          .attrs({ tabindex: "-1", "aria-label": "Role editor unavailable" })
          .class("sr-only"),
      (editing || pending || rejected) &&
        h.dialog
          .modal(true)
          .class(
            "fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-0.75rem)] max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 backdrop:bg-black/10"
          )
          .attrs({
            "aria-labelledby": h.id("title"),
            "aria-describedby": h.id("description")
          })
          .on("cancel", Message.DismissedEditor(), { preventDefault: "always" })
          .children(
            h.button
              .attrs({ type: "button", "aria-label": "Close" })
              .class(
                buttonVariants({
                  variant: "ghost",
                  size: "icon-sm",
                  class: "absolute end-2 top-2"
                })
              )
              .disabled(pending)
              .on("click", Message.DismissedEditor())
              .children(
                h.svg
                  .attrs({
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    "stroke-width": "2",
                    "stroke-linecap": "round",
                    "aria-hidden": "true"
                  })
                  .children(h.path.attr("d", "m18 6-12 12M6 6l12 12"))
              ),
            h.form
              .class("grid gap-4")
              .on("submit", Message.SubmittedRoles(), {
                preventDefault: "always"
              })
              .children(
                h.div
                  .class("grid gap-1 pe-7")
                  .children(
                    h.h2
                      .id(h.id("title"))
                      .class("text-base font-medium")
                      .children(memberRoleCopy.action),
                    h.p
                      .id(h.id("description"))
                      .class("text-muted-foreground")
                      .children(memberRoleCopy.description),
                    h.props.memberName &&
                      h.p
                        .class("font-medium wrap-anywhere")
                        .children(h.props.memberName)
                  ),
                (editing || pending) && roleChoices(h, phase),
                rejected &&
                  h.p
                    .attr("role", "alert")
                    .class("text-destructive")
                    .children(phase.message),
                editing &&
                  phase.error &&
                  h.p
                    .attr("role", "alert")
                    .class("text-destructive")
                    .children(phase.error),
                h.div
                  .class(
                    "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
                  )
                  .children(
                    h.button
                      .attrs({
                        type: "button",
                        autofocus:
                          rejected ||
                          (editing &&
                            phase.capability.assignableRoles.every((role) =>
                              roleDisabled(role, phase)
                            ))
                            ? ""
                            : undefined
                      })
                      .class(
                        buttonVariants({ variant: "outline", class: "h-8" })
                      )
                      .disabled(pending)
                      .on("click", Message.DismissedEditor())
                      .children("Cancel"),
                    !rejected &&
                      h.button
                        .attrs({
                          type: "submit",
                          "aria-disabled": !canSubmit ? "true" : undefined,
                          "data-loading": pending ? "" : undefined
                        })
                        .class(
                          buttonVariants({
                            class: "h-8 aria-disabled:opacity-50"
                          })
                        )
                        .children("Save changes")
                  )
              )
          )
    )
  }
})
