import { Array, Match, Option, Redacted, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Menu } from "effect/ui/kit"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import {
  CreateOrganizationInvitation,
  InvitationReceiptData,
  InvitationResult,
  type OrganizationInvitationRole,
  OrganizationInvitationRoleSchema
} from "./people-commands"
import { organizationIcon } from "./presentation"

const label = "Invite member"
const actionStyle =
  "h-auto min-h-8 min-w-0 rounded-lg bg-clip-padding px-2.5 py-1 text-sm leading-5 whitespace-normal wrap-anywhere outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const Email = Schema.Redacted(Schema.String)
const Failure = Schema.Literals([
  "invalid",
  "conflict",
  "invitation-limit-reached",
  "signed-out",
  "forbidden",
  "not-found",
  "unavailable"
])
const RoleDraft = UiSchema.TaggedEnum({
  FixedMember: {},
  Unselected: {},
  Selected: { role: OrganizationInvitationRoleSchema },
  Multiple: { roles: Schema.Array(OrganizationInvitationRoleSchema) }
})
const Open = UiSchema.TaggedEnum({
  Editing: {
    email: Email,
    roleDraft: RoleDraft,
    roleMenuOpen: Schema.Boolean,
    maybeFailure: Schema.Option(Failure)
  },
  Submitting: { email: Email, roleDraft: RoleDraft }
})
const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Opened: { organizationId: Schema.String, dialog: Open },
  Created: { organizationId: Schema.String }
})
const Message = UiSchema.TaggedEnum({
  OpenedDialog: {},
  DismissedDialog: {},
  EditedEmail: { email: Email },
  SelectedRole: { value: Schema.String },
  ToggledRole: { value: Schema.String },
  OpenedRoleMenu: {},
  DismissedRoleMenu: {},
  InvalidatedRoleDraft: {},
  SubmittedForm: {},
  SettledInvitation: { result: InvitationResult }
})

export const InviteMemberDialogEvent = UiSchema.TaggedEnum({
  InvitationCreated: { receipt: InvitationReceiptData }
})

export const invitationRoleLabelsField = {
  roles: Schema.optionalKey(Schema.Record(Schema.String, Schema.String))
}

const props = Schema.Struct({
  organizationId: Schema.String,
  ...invitationRoleLabelsField,
  className: Schema.optionalKey(Schema.String),
  disabled: Schema.optionalKey(Schema.Boolean),
  invitationLimitReached: Schema.optionalKey(Schema.Boolean),
  allowMultipleRoles: Schema.optionalKey(Schema.Literal(true)),
  assignableRoles: Schema.optionalKey(
    Schema.Array(OrganizationInvitationRoleSchema)
  )
})
export type InviteMemberDialogProps = typeof props.Type

const Def = Html.component({
  name: "InviteMemberDialog",
  props,
  model: Phase,
  message: Message,
  events: InviteMemberDialogEvent,
  restore: false
})

const edit = ({
  organizationId,
  email,
  roleDraft,
  roleMenuOpen = false,
  maybeFailure = Option.none()
}: {
  readonly organizationId: string
  readonly email: Redacted.Redacted
  readonly roleDraft: typeof RoleDraft.Type
  readonly roleMenuOpen?: boolean
  readonly maybeFailure?: Option.Option<typeof Failure.Type>
}) =>
  Phase.Opened({
    organizationId,
    dialog: Open.Editing({ email, roleDraft, roleMenuOpen, maybeFailure })
  })

const defaultRoleDraft = ({
  assignableRoles: roles,
  allowMultipleRoles
}: InviteMemberDialogProps) => {
  if (allowMultipleRoles) {
    const preferred = Array.contains(roles ?? [], "member")
      ? Option.some("member" as const)
      : Array.last(roles ?? [])
    return RoleDraft.Multiple({ roles: Option.toArray(preferred) })
  }
  if (roles === undefined) return RoleDraft.FixedMember()
  if (Array.contains(roles, "member"))
    return RoleDraft.Selected({ role: "member" })
  return Option.match(Array.head(roles), {
    onNone: () => RoleDraft.Unselected(),
    onSome: (role) => RoleDraft.Selected({ role })
  })
}

const selectedMultipleRoles = (
  draft: typeof RoleDraft.Type,
  assignableRoles: InviteMemberDialogProps["assignableRoles"]
) =>
  RoleDraft.is("Multiple")(draft) &&
  Array.every(draft.roles, (role) =>
    Array.contains(assignableRoles ?? [], role)
  )
    ? draft.roles
    : []

const canSubmitRole = (
  draft: typeof RoleDraft.Type,
  { assignableRoles, allowMultipleRoles }: InviteMemberDialogProps
) => {
  if (allowMultipleRoles)
    return Array.isReadonlyArrayNonEmpty(
      selectedMultipleRoles(draft, assignableRoles)
    )
  return RoleDraft.match(draft, {
    FixedMember: () => assignableRoles === undefined,
    Unselected: () => false,
    Selected: ({ role }) => Array.contains(assignableRoles ?? [], role),
    Multiple: () => false
  })
}

const roleDraftInvalidated = (
  draft: typeof RoleDraft.Type,
  { allowMultipleRoles, assignableRoles }: InviteMemberDialogProps
) => {
  if (RoleDraft.is("Unselected")(draft)) return false
  if (RoleDraft.is("Multiple")(draft))
    return (
      !allowMultipleRoles ||
      !Array.every(draft.roles, (role) =>
        Array.contains(assignableRoles ?? [], role)
      )
    )
  return allowMultipleRoles === true
}

const failureCopy = Match.type<typeof Failure.Type>().pipe(
  Match.when("invalid", () => "Enter a valid email address."),
  Match.when(
    "conflict",
    () => "This email already belongs to a member or has an invitation."
  ),
  Match.when(
    "invitation-limit-reached",
    () => "This organization has reached its invitation limit."
  ),
  Match.when("signed-out", () => "Sign in again to invite a member."),
  Match.when(
    "forbidden",
    () => "You do not have permission to invite members."
  ),
  Match.when("not-found", () => "This organization is no longer available."),
  Match.when(
    "unavailable",
    () => "Could not create the invitation. Try again."
  ),
  Match.exhaustive
)

const update = Def.update({
  OpenedDialog: ($) => {
    const { organizationId, disabled } = $.props
    if (
      disabled ||
      (Phase.is("Opened")($.model) &&
        ($.model.organizationId === organizationId ||
          Open.is("Submitting")($.model.dialog)))
    ) {
      return $
    }
    return $.set(
      edit({
        organizationId,
        email: Redacted.make(""),
        roleDraft: defaultRoleDraft($.props)
      })
    )
  },

  DismissedDialog: ($) =>
    Phase.is("Opened")($.model) && Open.is("Editing")($.model.dialog)
      ? $.set(Phase.Closed())
      : $,

  EditedEmail: ($, { email }) => {
    if (
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      $.model.organizationId !== $.props.organizationId
    ) {
      return $
    }
    const { organizationId, dialog } = $.model
    return $.set(
      edit({
        organizationId,
        email,
        roleDraft: dialog.roleDraft,
        roleMenuOpen: dialog.roleMenuOpen,
        maybeFailure: Option.filter(
          dialog.maybeFailure,
          (failure) => failure === "invitation-limit-reached"
        )
      })
    )
  },

  SelectedRole: ($, { value }) => {
    if (
      $.props.allowMultipleRoles ||
      $.props.disabled ||
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      $.model.organizationId !== $.props.organizationId
    ) {
      return $
    }
    const maybeRole = Array.findFirst(
      $.props.assignableRoles ?? [],
      (role) => role === value
    )
    if (Option.isNone(maybeRole)) return $
    const { organizationId, dialog } = $.model
    return $.set(
      edit({
        organizationId,
        email: dialog.email,
        roleDraft: RoleDraft.Selected({ role: maybeRole.value }),
        maybeFailure: dialog.maybeFailure
      })
    )
  },

  ToggledRole: ($, { value }) => {
    if (
      !$.props.allowMultipleRoles ||
      $.props.disabled ||
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      $.model.organizationId !== $.props.organizationId ||
      !$.model.dialog.roleMenuOpen
    )
      return $
    const { organizationId, dialog } = $.model
    const maybeRole = Array.findFirst(
      $.props.assignableRoles ?? [],
      (role) => role === value
    )
    if (Option.isNone(maybeRole)) return $
    const selected = selectedMultipleRoles(
      dialog.roleDraft,
      $.props.assignableRoles
    )
    const role = maybeRole.value
    const checked = Array.contains(selected, role)
    if (checked && selected.length === 1) return $
    const roles = checked
      ? Array.filter(selected, (entry) => entry !== role)
      : Array.append(selected, role)
    return $.set(
      edit({
        ...dialog,
        organizationId,
        roleDraft: RoleDraft.Multiple({ roles })
      })
    )
  },

  OpenedRoleMenu: ($) => {
    if (
      !$.props.allowMultipleRoles ||
      $.props.disabled ||
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      $.model.organizationId !== $.props.organizationId
    )
      return $
    const { organizationId, dialog } = $.model
    return $.set(edit({ ...dialog, organizationId, roleMenuOpen: true }))
  },

  DismissedRoleMenu: ($) => {
    if (
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      !$.model.dialog.roleMenuOpen
    )
      return $
    const { organizationId, dialog } = $.model
    return $.set(edit({ ...dialog, organizationId, roleMenuOpen: false }))
  },

  InvalidatedRoleDraft: ($) => {
    if (!Phase.is("Opened")($.model) || !Open.is("Editing")($.model.dialog))
      return $
    const { organizationId, dialog } = $.model
    if (
      organizationId !== $.props.organizationId ||
      !roleDraftInvalidated(dialog.roleDraft, $.props)
    )
      return $
    return $.set(
      edit({
        ...dialog,
        organizationId,
        roleDraft: RoleDraft.Unselected(),
        roleMenuOpen: false
      })
    )
  },

  SubmittedForm: ($) => {
    if (
      $.props.disabled ||
      $.props.invitationLimitReached ||
      !Phase.is("Opened")($.model) ||
      !Open.is("Editing")($.model.dialog) ||
      $.model.organizationId !== $.props.organizationId ||
      !canSubmitRole($.model.dialog.roleDraft, $.props) ||
      Option.contains($.model.dialog.maybeFailure, "invitation-limit-reached")
    ) {
      return $
    }
    const { organizationId } = $.model
    const { email, roleDraft } = $.model.dialog
    const address = Redacted.value(email).trim()
    if (address.length > 254 || !emailPattern.test(address)) {
      return $.set(
        edit({
          organizationId,
          email,
          roleDraft,
          maybeFailure: Option.some("invalid")
        })
      )
    }

    return $.set(
      Phase.Opened({
        organizationId,
        dialog: Open.Submitting({ email, roleDraft })
      })
    ).run(
      CreateOrganizationInvitation.make({
        organizationId,
        email: Redacted.make(address),
        ...(RoleDraft.is("Selected")(roleDraft) && {
          selectedRole: roleDraft.role
        }),
        ...(RoleDraft.is("Multiple")(roleDraft) && {
          selectedRoles: roleDraft.roles
        })
      }).pipe(Command.map((result) => Message.SettledInvitation({ result })))
    )
  },

  SettledInvitation: ($, { result }) => {
    if (
      !Phase.is("Opened")($.model) ||
      !Open.is("Submitting")($.model.dialog)
    ) {
      return $
    }
    const {
      organizationId,
      dialog: { email, roleDraft }
    } = $.model
    if ($.props.organizationId !== organizationId) {
      return $.set(Phase.Closed())
    }
    const expectedRole = RoleDraft.match(roleDraft, {
      FixedMember: () => "member",
      Unselected: () => undefined,
      Selected: ({ role }) => role,
      Multiple: ({ roles }) => roles.join(",")
    })
    const reportFailure = (failure: typeof Failure.Type) =>
      $.set(
        edit({
          organizationId,
          email,
          roleDraft,
          maybeFailure: Option.some(failure)
        })
      )
    return InvitationResult.match(result, {
      Created: ({ receipt }) => {
        const value = Redacted.value(receipt)
        if (
          value.organizationId !== organizationId ||
          value.invitation.role !== expectedRole
        ) {
          return reportFailure("unavailable")
        }
        return $.set(Phase.Created({ organizationId })).emit(
          InviteMemberDialogEvent.InvitationCreated({ receipt })
        )
      },

      InvalidInput: () => reportFailure("invalid"),

      Conflict: () => reportFailure("conflict"),

      InvitationLimitReached: () => reportFailure("invitation-limit-reached"),

      SignedOut: () => reportFailure("signed-out"),

      Forbidden: () => reportFailure("forbidden"),

      NotFound: () => reportFailure("not-found"),

      Unavailable: () => reportFailure("unavailable")
    })
  }
})

const defaultRoleLabels = { member: "Member", admin: "Admin", owner: "Owner" }

const invitationRoleLabel = (
  role: OrganizationInvitationRole,
  { roles = defaultRoleLabels }: Pick<InviteMemberDialogProps, "roles">
) => (Object.hasOwn(roles, role) ? (roles[role] ?? role) : role)

const multipleRoleField = Def.fragment((h, dialog: typeof Open.Type) => {
  const roles = Array.dedupe(h.props.assignableRoles ?? [])
  const selected = selectedMultipleRoles(dialog.roleDraft, roles)
  const summary = Array.match(selected, {
    onEmpty: () => "Select roles",
    onNonEmpty: (chosen) =>
      Array.map(chosen, (role) => invitationRoleLabel(role, h.props)).join(", ")
  })
  const empty = Array.isReadonlyArrayEmpty(roles)
  const pending = Open.is("Submitting")(dialog)
  const disabled = pending || h.props.disabled === true || empty
  const items = Array.map(roles, (role) => {
    const checked = Array.contains(selected, role)
    return {
      value: role,
      label: invitationRoleLabel(role, h.props),
      checked,
      disabled: checked && selected.length === 1
    }
  })
  return h.div.class("grid gap-2").children(
    h.label
      .attr("for", h.id("role"))
      .class("text-sm leading-snug font-medium wrap-anywhere")
      .children("Role"),
    Menu(h, {
      key: "invitation-role-menu",
      props: {
        open: Open.is("Editing")(dialog) && dialog.roleMenuOpen && !disabled,
        disabled,
        items,
        side: "bottom",
        sideOffset: 4,
        align: "start",
        modal: false
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedRoleMenu(),
        RequestedClose: () => Message.DismissedRoleMenu(),
        Picked: ({ value }) => Message.ToggledRole({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.children(
          menu
            .trigger({
              element: h.button.id(h.id("role")).attrs({
                "aria-label": `Role: ${summary}`,
                "aria-describedby": empty ? h.id("role-hint") : undefined
              })
            })
            .class(
              buttonVariants({
                variant: "outline",
                class: `${actionStyle} w-full justify-between bg-popover shadow-none`
              })
            )
            .children(
              h.span.class("min-w-0 wrap-anywhere").children(summary),
              organizationIcon(h, "chevrons")
            ),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "w-(--anchor-width) min-w-32 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  Array.map(items, ({ value, label: roleLabel, checked }) =>
                    menu
                      .checkboxItem({
                        element: h.div.key(value),
                        value,
                        closeOnClick: false
                      })
                      .class(
                        "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                      )
                      .children(
                        h.span
                          .class("grid size-4 shrink-0 place-items-center")
                          .children(checked && organizationIcon(h, "check")),
                        h.span
                          .class("min-w-0 wrap-anywhere")
                          .children(roleLabel)
                      )
                  )
                )
            )
        )
    }),
    empty &&
      h.p
        .id(h.id("role-hint"))
        .class("text-sm text-muted-foreground")
        .children("No invitation roles are available.")
  )
})

const roleField = Def.fragment((h, dialog: typeof Open.Type) => {
  const { assignableRoles } = h.props
  const { roleDraft } = dialog
  if (h.props.allowMultipleRoles) return multipleRoleField(h, dialog)
  if (
    assignableRoles === undefined &&
    !RoleDraft.is("FixedMember")(roleDraft)
  ) {
    return h.p
      .class("text-sm text-muted-foreground")
      .children("Invitation roles changed. Reopen the dialog to continue.")
  }
  if (assignableRoles === undefined && RoleDraft.is("FixedMember")(roleDraft)) {
    return h.dl
      .class("grid gap-2 text-sm")
      .children(
        h.dt.class("leading-snug font-medium wrap-anywhere").children("Role"),
        h.dd
          .class(
            "flex min-h-8 items-center wrap-anywhere text-muted-foreground"
          )
          .children(invitationRoleLabel("member", h.props))
      )
  }
  const roles = Array.dedupe(assignableRoles ?? [])
  const selected =
    RoleDraft.is("Selected")(roleDraft) && Array.contains(roles, roleDraft.role)
      ? roleDraft.role
      : ""
  return h.div.class("grid gap-2").children(
    h.label
      .attr("for", h.id("role"))
      .class("text-sm leading-snug font-medium wrap-anywhere")
      .children("Role"),
    h.select
      .id(h.id("role"))
      .class(
        inputVariants({
          class:
            "h-8 rounded-lg bg-transparent px-2.5 py-1 text-sm shadow-none focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
        })
      )
      .attrs({
        name: "role",
        required: "",
        "aria-describedby": roles.length === 0 ? h.id("role-hint") : undefined
      })
      .value(selected)
      .disabled(Open.is("Submitting")(dialog) || roles.length === 0)
      .on("change", ({ value }) => Message.SelectedRole({ value }))
      .children(
        h.option.attrs({ value: "", disabled: "" }).children("Select a role"),
        Array.map(roles, (role) =>
          h.option
            .key(role)
            .attr("value", role)
            .children(invitationRoleLabel(role, h.props))
        )
      ),
    roles.length === 0 &&
      h.p
        .id(h.id("role-hint"))
        .class("text-sm text-muted-foreground")
        .children("No invitation roles are available.")
  )
})

const inviteFields = Def.fragment(
  (
    h,
    dialog: typeof Open.Type,
    maybeFailure: Option.Option<typeof Failure.Type>
  ) => {
    const pending = Open.is("Submitting")(dialog)
    const atCap = Option.contains(maybeFailure, "invitation-limit-reached")
    const invalid =
      Option.contains(maybeFailure, "invalid") ||
      Option.contains(maybeFailure, "conflict")
    const alert =
      Option.isSome(maybeFailure) &&
      h.p
        .id(h.id("error"))
        .attr("role", "alert")
        .class("text-sm wrap-anywhere text-destructive")
        .children(failureCopy(maybeFailure.value))

    return h.div.class("flex flex-col gap-4").children(
      h.div.class("grid gap-2").children(
        h.label
          .attr("for", h.id("email"))
          .class("text-sm leading-snug font-medium wrap-anywhere")
          .children("Email"),
        h.input
          .id(h.id("email"))
          .class(
            inputVariants({
              class:
                "h-8 rounded-lg bg-transparent px-2.5 py-1 text-base shadow-none focus-visible:ring-ring/50 disabled:bg-input/50 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80"
            })
          )
          .attrs({
            name: "email",
            type: "email",
            placeholder: "Email",
            autocomplete: "email",
            maxlength: "254",
            required: "",
            autofocus: "",
            "aria-invalid": invalid ? "true" : undefined,
            "aria-describedby": Option.isSome(maybeFailure)
              ? h.id("error")
              : undefined
          })
          .value(Redacted.value(dialog.email))
          .disabled(pending)
          .on("input", ({ value }) =>
            Message.EditedEmail({ email: Redacted.make(value) })
          ),
        !atCap && alert
      ),
      h.div.class("grid gap-2").children(roleField(h, dialog), atCap && alert)
    )
  }
)

const inviteForm = Def.fragment((h, dialog: typeof Open.Type) => {
  const pending = Open.is("Submitting")(dialog)
  const maybeResultFailure = Open.is("Editing")(dialog)
    ? dialog.maybeFailure
    : Option.none()
  const maybeFailure = h.props.invitationLimitReached
    ? Option.some<typeof Failure.Type>("invitation-limit-reached")
    : maybeResultFailure
  const choosesRole =
    h.props.allowMultipleRoles || h.props.assignableRoles !== undefined

  return h.dialog
    .modal(true)
    .class(
      "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-none rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm"
    )
    .attrs({
      "aria-labelledby": h.id("title"),
      "aria-describedby": h.id("description")
    })
    .on("cancel", Message.DismissedDialog(), { preventDefault: "always" })
    .children(
      h.form
        .class("flex flex-col gap-6")
        .attrs({
          "aria-labelledby": h.id("title"),
          novalidate: "",
          "aria-busy": pending ? "true" : undefined
        })
        .on("submit", Message.SubmittedForm(), { preventDefault: "always" })
        .children(
          h.div.class("grid gap-2").children(
            h.h2
              .id(h.id("title"))
              .class(
                "flex items-center gap-2 pr-8 text-base leading-none font-medium wrap-anywhere"
              )
              .children(
                h.svg
                  .class("size-6 shrink-0")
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
                      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
                    ),
                    h.circle.attrs({ cx: "9", cy: "7", r: "4" }),
                    h.line.attrs({ x1: "19", x2: "19", y1: "8", y2: "14" }),
                    h.line.attrs({ x1: "22", x2: "16", y1: "11", y2: "11" })
                  ),
                label
              ),
            h.p
              .id(h.id("description"))
              .class("text-sm text-muted-foreground")
              .children(
                choosesRole
                  ? "Create an invitation to join this organization. Choose the role they'll have once they accept."
                  : "Create an invitation to join this organization."
              )
          ),
          inviteFields(h, dialog, maybeFailure),
          h.div
            .class(
              "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
            )
            .children(
              h.button
                .attr("type", "button")
                .class(
                  buttonVariants({
                    variant: "outline",
                    class: `${actionStyle} border-transparent shadow-none hover:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50`
                  })
                )
                .disabled(pending)
                .on("click", Message.DismissedDialog())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants({ class: `${actionStyle} shrink` }))
                .disabled(
                  pending ||
                    h.props.disabled === true ||
                    !canSubmitRole(dialog.roleDraft, h.props) ||
                    Option.contains(maybeFailure, "invitation-limit-reached")
                )
                .children(pending ? "Creating invitation…" : label)
            )
        ),
      h.button
        .attrs({ type: "button", "aria-label": "Close" })
        .class(
          buttonVariants({
            variant: "ghost",
            size: "icon-sm",
            class:
              "absolute top-2 right-2 rounded-[min(var(--radius-md),12px)] text-sm leading-5 outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:hover:bg-muted/50 [&_svg]:size-4"
          })
        )
        .disabled(pending)
        .on("click", Message.DismissedDialog())
        .children(organizationIcon(h, "close"))
    )
})

export const InviteMemberDialog = Def.make({
  init: () => Phase.Closed(),
  update,
  subscriptions: ({ model, props: current }) => [
    Phase.is("Opened")(model) &&
      model.organizationId === current.organizationId &&
      Open.is("Editing")(model.dialog) &&
      roleDraftInvalidated(model.dialog.roleDraft, current) &&
      Subscription.make(
        "invitation-role-capability",
        Stream.make(Message.InvalidatedRoleDraft())
      )
  ],
  view: (h, phase) =>
    h.div.class(h.props.className).children(
      h.button
        .attrs({ type: "button", "aria-haspopup": "dialog" })
        .class(
          buttonVariants({
            size: "sm",
            class: "rounded-[min(var(--radius-md),12px)] text-[0.8rem]"
          })
        )
        .disabled(
          h.props.disabled === true ||
            (Phase.is("Opened")(phase) && Open.is("Submitting")(phase.dialog))
        )
        .on("click", Message.OpenedDialog())
        .children(label),
      Phase.is("Opened")(phase) &&
        phase.organizationId === h.props.organizationId &&
        inviteForm(h, phase.dialog),
      h.p
        .attr("role", "status")
        .class("text-sm text-muted-foreground")
        .children(
          Phase.is("Created")(phase) &&
            phase.organizationId === h.props.organizationId &&
            h.span.children("Invitation created")
        )
    )
})
