import { Array, Effect, Option, Redacted, Schema, pipe } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Menu, Popover } from "effect/ui/kit"
import { evolve } from "effect/ui/UiStruct"
import { TableResend, settleTableResend } from "./people-table-resend"
import {
  ResendOrganizationInvitation,
  ResendResult
} from "./resend-invitation-commands"
import {
  readPeopleColumns,
  writePeopleColumns
} from "./people-table-preferences"
import {
  nextPeopleSort,
  peopleSortColumns,
  peopleSortHeader,
  sortPeopleRows,
  type PeopleSort
} from "./people-table-sort"
import { button, buttonVariants } from "#ui/button"
import { inputGroup, inputVariants } from "#ui/input"
import {
  bulkInvitationCopy,
  BulkInvitationDialog,
  bulkInvitationIcon,
  bulkInvitationOutcome,
  BulkInvitationPhase,
  BulkInvitationSelection,
  emptyBulkInvitationSelection,
  selectBulkRows
} from "./bulk-cancel-invitations"
import {
  bulkMemberCopy,
  bulkMemberOutcome,
  BulkMemberPhase,
  BulkMemberSelection,
  BulkRemoveMembers,
  emptyBulkMemberSelection,
  selectMemberRows,
  settleMemberRemovals
} from "./bulk-remove-members"
import {
  applyCancellationRefresh,
  cancellationCopy,
  cancellationRefreshMessage,
  CancellationRefresh,
  CancelInvitation,
  emptyCancellationRefresh,
  recordCancellation,
  refreshCanceledInvitations,
  settleCancellationRefresh
} from "./cancel-invitation"
import {
  BulkCancellationReceipts,
  CancelSelectedInvitations,
  InvitationCancellationReceipt
} from "./cancel-invitation-commands"
import {
  EditMemberRolesDialog,
  memberRoleCopy
} from "./edit-member-roles-dialog"
import {
  InviteMemberDialog,
  invitationRoleLabelsField
} from "./invite-member-dialog"
import {
  BulkMemberRemovalResults,
  MemberRemovalCapability,
  MemberRemovalReceipt,
  RemoveSelectedMembers
} from "./member-removal-commands"
import { LeaveOrganizationDialog } from "./leave-organization-dialog"
import {
  LifecycleActionResult,
  RunOrganizationLifecycleAction
} from "./lifecycle-commands"
import { MemberRoleReceipt } from "./member-role-commands"
import {
  MemberPagePhase,
  MemberPaging,
  lastMemberOffset,
  memberPageSizes,
  memberPagingProps,
  memberReadMessages,
  nextMemberRead,
  peopleMessages,
  PeopleState,
  peopleProps,
  peopleStateFrom,
  readMemberPage,
  readPeople,
  recordInvitation,
  retainMemberWindow
} from "./people-state"
import {
  InvitationReceiptData,
  OrganizationInvitationRoleSchema,
  OrganizationPeopleSnapshotSchema,
  PeopleResult,
  ReadOrganizationPeople,
  type OrganizationMemberPage,
  type OrganizationPeopleSnapshot
} from "./people-commands"
import { renderUserAvatar } from "../../user/user-avatar"
import { organizationIcon } from "./presentation"
import { RemoveMemberDialog, memberRemovalCopy } from "./remove-member-dialog"

export const rosterProps = {
  ...peopleProps,
  ...invitationRoleLabelsField,
  organizationName: Schema.optionalKey(Schema.String),
  hideInvite: Schema.optionalKey(Schema.Boolean),
  inviteInEmptyState: Schema.optionalKey(Schema.Boolean),
  localization: Schema.optionalKey(
    Schema.Struct({
      pageOf: Schema.optionalKey(Schema.String),
      rowsPerPage: Schema.optionalKey(Schema.String)
    })
  ),
  state: Schema.optionalKey(PeopleState)
}

const columnsState = Schema.Struct({
  showRole: Schema.Boolean,
  showCreated: Schema.Boolean,
  showStatus: Schema.Boolean
})
const tableKind = Schema.Literals(["members", "invitations"])
const ReadColumns = Command.make(
  "organization/ReadPeopleColumns",
  { args: { kind: tableKind } },
  ({ kind }) => Effect.sync(() => readPeopleColumns(kind))
)
const SaveColumns = Command.make(
  "organization/SavePeopleColumns",
  { args: { kind: tableKind, columns: columnsState } },
  ({ kind, columns }) =>
    Effect.sync(() => {
      writePeopleColumns(kind, columns)
    })
)

const model = Schema.Struct({
  state: PeopleState,
  paging: Schema.NullOr(MemberPaging),
  query: Schema.Redacted(Schema.String),
  role: Schema.String,
  status: Schema.String,
  sorting: Schema.Array(
    Schema.Struct({
      column: Schema.Literals(peopleSortColumns),
      direction: Schema.Literals(["asc", "desc"])
    })
  ),
  columnsTouched: Schema.Boolean,
  resend: TableResend,
  openFilter: Schema.NullOr(Schema.Literals(["role", "status"])),
  columnsOpen: Schema.Boolean,
  pageSizeOpen: Schema.Boolean,
  showRole: Schema.Boolean,
  showCreated: Schema.Boolean,
  showStatus: Schema.Boolean,
  localOffset: Schema.Int,
  localLimit: Schema.Int,
  cancellation: CancellationRefresh,
  singleCancellations: Schema.Int,
  createdFromEmpty: Schema.Boolean,
  bulkCancellation: BulkInvitationSelection,
  memberChangeRevision: Schema.Int,
  lastMemberChange: Schema.NullOr(Schema.Literals(["role", "removal", "bulk"])),
  memberAnnouncementRevision: Schema.Int,
  bulkMemberSelection: BulkMemberSelection,
  memberRemovalGrants: Schema.Struct({
    window: Schema.String,
    ids: Schema.Array(Schema.String)
  }),
  removedMemberIds: Schema.Array(Schema.String),
  memberOnlyPageRevision: Schema.NullOr(Schema.Int),
  refreshedMemberRows: Schema.NullOr(
    Schema.Redacted(
      OrganizationPeopleSnapshotSchema.mapFields(
        ({ members, viewerMembership }) => ({ members, viewerMembership })
      )
    )
  ),
  memberRefreshFailed: Schema.Boolean
})

const MemberPageDirection = Schema.Literals([
  "first",
  "previous",
  "next",
  "last"
])

const MemberChange = UiSchema.TaggedEnum({
  Role: { receipt: MemberRoleReceipt },
  Removal: { receipt: MemberRemovalReceipt },
  BulkRemoval: { results: BulkMemberRemovalResults }
})

const completedLeave = {
  organizationId: Schema.String,
  action: Schema.Literal("leave")
}
export const PeopleLeaveEvent = UiSchema.TaggedEnum({
  Completed: completedLeave
})
export const MemberRosterEvent = UiSchema.TaggedEnum({
  Completed: completedLeave,
  InvitationCreated: { receipt: InvitationReceiptData }
})

const LeaveMessage = UiSchema.TaggedEnum({
  Opened: {},
  Dismissed: {},
  FocusRestored: {},
  Confirmed: {},
  Settled: { result: LifecycleActionResult }
})
const leaveTrigger = Html.ref("MemberLeaveTrigger", "button")
const MemberLeave = Html.component({
  name: "MemberLeave",
  props: Schema.Struct({ organizationId: Schema.String, name: Schema.String }),
  model: Schema.Literals([
    "closed",
    "confirming",
    "pending",
    "failed",
    "completed"
  ]),
  message: LeaveMessage,
  events: PeopleLeaveEvent,
  restore: false
})
  .make({
    init: () => "closed" as const,
    update: {
      Opened: ($) => ($.model === "closed" ? $.set("confirming") : $),
      Dismissed: ($) =>
        $.model === "confirming" || $.model === "failed"
          ? $.set("closed").run(
              HtmlCommand.focus(leaveTrigger, () =>
                LeaveMessage.FocusRestored()
              )
            )
          : $,
      FocusRestored: ($) => $,
      Confirmed: ($) =>
        $.model === "confirming" || $.model === "failed"
          ? $.set("pending").run(
              RunOrganizationLifecycleAction.make({
                organizationId: $.props.organizationId,
                action: "leave"
              }).pipe(Command.map((result) => LeaveMessage.Settled({ result })))
            )
          : $,
      Settled: ($, { result }) => {
        if ($.model !== "pending") return $
        if (
          !LifecycleActionResult.is("Confirmed")(result) ||
          result.receipt.organizationId !== $.props.organizationId ||
          result.receipt.action !== "leave"
        )
          return $.set("failed")
        return $.set("completed").emit(
          PeopleLeaveEvent.Completed({
            organizationId: $.props.organizationId,
            action: "leave"
          })
        )
      }
    },
    view: (h, phase) =>
      h.div.children(
        h.button
          .ref(leaveTrigger)
          .attrs({
            type: "button",
            "aria-haspopup": "dialog",
            "aria-label": "Leave organization",
            title: "Leave organization"
          })
          .class(
            buttonVariants({
              size: "icon",
              variant: "outline",
              class:
                "size-8 rounded-lg [&_svg]:size-4 border-border shadow-none dark:border-input dark:bg-input/30 dark:hover:bg-input/50 text-destructive hover:bg-muted hover:text-foreground"
            })
          )
          .disabled(phase === "pending" || phase === "completed")
          .on("click", LeaveMessage.Opened())
          .children(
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
              .class("size-4")
              .children(
                h.path.attr("d", "m16 17 5-5-5-5"),
                h.path.attr("d", "M21 12H9"),
                h.path.attr("d", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4")
              )
          ),
        phase !== "closed" &&
          phase !== "completed" &&
          LeaveOrganizationDialog(h, {
            props: {
              name: h.props.name,
              pending: phase === "pending",
              failed: phase === "failed"
            },
            onEmit: {
              Dismissed: () => LeaveMessage.Dismissed(),
              Confirmed: () => LeaveMessage.Confirmed()
            }
          })
      )
  })
  .pipe(
    Component.provide(
      RunOrganizationLifecycleAction.toLayer(
        Effect.serviceOption(RunOrganizationLifecycleAction).pipe(
          Effect.map(
            Option.getOrElse(
              () => () => Effect.succeed(LifecycleActionResult.Unavailable())
            )
          )
        )
      )
    )
  )

const Message = UiSchema.TaggedEnum({
  Completed: completedLeave,
  ...peopleMessages,
  ...memberReadMessages,
  ...cancellationRefreshMessage,
  ConfirmedMemberChange: {
    change: MemberChange
  },
  ObservedMemberRemoval: {
    scope: MemberRemovalCapability,
    window: Schema.String
  },
  ChangedMemberSelection: {
    visible: Schema.Array(Schema.String),
    clicked: Schema.optionalKey(Schema.String),
    shift: Schema.optionalKey(Schema.Boolean)
  },
  OpenedBulkRemoval: {},
  DismissedBulkRemoval: {},
  ConfirmedBulkRemoval: {},
  RefreshedMemberRoster: { revision: Schema.Int, result: PeopleResult },
  FocusedMemberChangeFeedback: {},
  CanceledInvitation: {
    receipt: InvitationCancellationReceipt,
    restoreFocus: Schema.Boolean
  },
  FocusedCancellationFeedback: {},
  ChangedInvitationSelection: {
    visible: Schema.Array(Schema.String),
    clicked: Schema.optionalKey(Schema.String),
    shift: Schema.optionalKey(Schema.Boolean)
  },
  OpenedBulkCancellation: {},
  DismissedBulkCancellation: {},
  ConfirmedBulkCancellation: {},
  SettledBulkCancellation: { receipts: BulkCancellationReceipts },
  MovedMemberPage: { direction: MemberPageDirection },
  ChangedMemberPageSize: { value: Schema.String },
  OpenedPageSize: {},
  ClosedPageSize: {},
  Searched: { query: Schema.Redacted(Schema.String) },
  FilteredRole: { role: Schema.String },
  FilteredStatus: { status: Schema.String },
  SortedColumn: {
    column: Schema.Literals(peopleSortColumns),
    shift: Schema.Boolean
  },
  ReadColumnPreferences: { columns: columnsState },
  SavedColumnPreferences: {},
  RequestedResend: { invitationId: Schema.String },
  SettledResend: {
    organizationId: Schema.String,
    invitationId: Schema.String,
    result: ResendResult
  },
  OpenedFilter: { kind: Schema.Literals(["role", "status"]) },
  ClosedFilter: {},
  OpenedColumns: {},
  DismissedColumns: {},
  ToggledColumn: { column: Schema.Literals(["role", "created", "status"]) },
  MovedLocalPage: { offset: Schema.Int }
})

const Kind = Schema.Literals(["members", "invitations"])

export const RosterEvent = UiSchema.TaggedEnum({
  Completed: completedLeave,
  InvitationCreated: { receipt: InvitationReceiptData },
  ObservedPagedPeople: { state: PeopleState }
})

const Def = Html.component({
  name: "OrganizationRoster",
  props: Schema.Struct({
    ...rosterProps,
    ...memberPagingProps,
    kind: Kind,
    canCancelInvitation: Schema.optionalKey(Schema.Boolean)
  }),
  model,
  message: Message,
  events: RosterEvent,
  restore: false
})

type RosterKind = typeof Kind.Type

type RosterRow = {
  readonly id: string
  readonly primary: string
  readonly email: string
  readonly role: string
  readonly status: string
  readonly canResend?: boolean
  readonly created: string
}

const heading = { members: "Members", invitations: "Invitations" }
const columns = {
  members: [
    { key: "primary", label: "Member" },
    { key: "role", label: "Role" }
  ],
  invitations: [
    { key: "primary", label: "Email" },
    { key: "created", label: "Invited at" },
    { key: "role", label: "Role" },
    { key: "status", label: "Status" }
  ]
} as const

type Column = (typeof columns)[RosterKind][number]

const cell = "p-2 align-middle [&:has([role=checkbox])]:pr-0"
const tableFrame =
  "relative overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10"
const tableClass = "w-full text-left text-sm"
const badge =
  "inline-flex rounded-full border bg-muted px-2 py-0.5 text-xs font-medium"
const statusBadge: Readonly<Record<string, string>> = {
  pending: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  accepted: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  rejected: "bg-destructive/10 text-destructive",
  canceled: "bg-muted text-muted-foreground"
}
const labelCase = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1)
const roleNames = (value: string) =>
  Array.map(value.split(","), (role) => role.trim())

const roleLabel = (value: string) =>
  roleNames(value)
    .map((role) => labelCase(role))
    .join(", ")

const rowsFor = (
  snapshot: OrganizationPeopleSnapshot,
  kind: RosterKind
): readonly RosterRow[] =>
  kind === "members"
    ? Array.map(snapshot.members, ({ id, name, email, role }) => ({
        id,
        primary: name,
        email,
        role,
        status: "",
        created: ""
      }))
    : Array.map(
        snapshot.invitations,
        ({ id, email, role, status, createdAt, canResend }) => ({
          id,
          primary: email,
          email,
          role,
          status,
          canResend: canResend === true,
          created: createdAt
        })
      )

const invitedAt = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "short"
})

const serverSorting = (direction?: "asc" | "desc"): PeopleSort =>
  direction === undefined ? [] : [{ column: "role", direction }]

const options = (values: readonly string[]) => [...new Set(values)].sort()

const matchingRows = (
  rows: readonly RosterRow[],
  filters: typeof model.Type
) => {
  const query = Redacted.value(filters.query).trim().toLowerCase()
  return pipe(
    rows,
    Array.filter(
      (row) =>
        (row.primary.toLowerCase().includes(query) ||
          row.email.toLowerCase().includes(query)) &&
        (!filters.role || roleNames(row.role).includes(filters.role)) &&
        (!filters.status || row.status === filters.status)
    ),
    (visible) => sortPeopleRows(visible, filters.sorting)
  )
}

const tableHeader = Def.fragment(
  (
    h,
    {
      column,
      sorting,
      sortable
    }: {
      readonly column: Column
      readonly sorting: PeopleSort
      readonly sortable: boolean
    }
  ) => {
    const { ariaSort, priority } = peopleSortHeader(sorting, column.key)
    return h.th
      .class("h-10 px-2 align-middle whitespace-nowrap")
      .attrs({
        scope: "col",
        "aria-sort": sortable ? ariaSort : undefined
      })
      .children(
        sortable
          ? h.button
              .attr("type", "button")
              .class(buttonVariants({ variant: "ghost", size: "sm" }))
              .on("click", ({ shift }) =>
                Message.SortedColumn({ column: column.key, shift })
              )
              .children(
                column.label,
                priority !== null &&
                  h.span
                    .attr("aria-hidden", "true")
                    .children(
                      ariaSort === "descending" ? "↓" : "↑",
                      h.span
                        .class("text-[10px] tabular-nums")
                        .children(String(priority))
                    )
              )
          : h.span.class("px-2.5 text-xs font-medium").children(column.label)
      )
  }
)

const IdentityMessage = UiSchema.TaggedEnum({
  OpenedIdentity: {},
  DismissedIdentity: {}
})

const MemberIdentity = Html.component({
  name: "MemberIdentity",
  props: Schema.Struct({ name: Schema.String, email: Schema.String }),
  model: Schema.Boolean,
  message: IdentityMessage,
  restore: false
}).make({
  init: () => false,
  update: {
    OpenedIdentity: ($) => $.set(true),
    DismissedIdentity: ($) => $.set(false)
  },
  view: (h, open) => {
    const { name, email } = h.props
    const identity = name || email
    return Popover(h, {
      props: { open, align: "start", sideOffset: 4 },
      onEmit: {
        RequestedOpen: () => IdentityMessage.OpenedIdentity(),
        RequestedClose: () => IdentityMessage.DismissedIdentity(),
        Settled: () => undefined
      },
      view: (popover) =>
        h.div.children(
          popover
            .trigger({
              element: h.button
                .id(h.id("identity"))
                .attr("aria-label", `View member identity: ${identity}`)
            })
            .class(
              "flex w-full min-w-0 items-center gap-2 rounded-sm text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            )
            .children(
              renderUserAvatar(h, { user: { name, email } }),
              h.span
                .class("grid min-w-0 flex-1 text-sm/tight")
                .children(
                  h.span.class("truncate font-medium").children(identity),
                  name !== "" &&
                    h.span
                      .class("truncate text-xs text-muted-foreground")
                      .children(email)
                )
            ),
          popover.portal(h.div)?.children(
            popover
              .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
              .children(
                popover
                  .popup(h.div)
                  .class(
                    "grid w-[min(22rem,var(--available-width))] max-h-(--available-height) gap-2 overflow-y-auto rounded-lg bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                  )
                  .children(
                    popover
                      .title(h.h3)
                      .class("text-sm font-semibold")
                      .children("Member identity"),
                    name !== "" &&
                      h.p
                        .class("text-sm font-medium wrap-anywhere")
                        .children(name),
                    h.p
                      .class("text-sm wrap-anywhere text-muted-foreground")
                      .children(email),
                    popover
                      .close(h.button.attr("aria-label", "Close identity"))
                      .class(
                        buttonVariants({
                          variant: "outline",
                          size: "sm",
                          class: "justify-self-start"
                        })
                      )
                      .children("Close")
                  )
              )
          )
        )
    })
  }
})

const bulkTriggerRef = Html.ref("BulkCancellationTrigger", "button")
const bulkFeedbackRef = Html.ref("BulkCancellationFeedback", "p")
const bulkMemberTriggerRef = Html.ref("BulkMemberRemovalTrigger", "button")

const selectionCheckbox = Def.fragment(
  (
    h,
    props: {
      readonly label: string
      readonly checked: "false" | "true" | "mixed"
      readonly disabled: boolean
      readonly visible: readonly string[]
      readonly invitationId?: string
      readonly onMemberSelection?: (shift: boolean) => typeof Message.Type
    }
  ) =>
    h.button
      .attrs({
        type: "button",
        role: "checkbox",
        "aria-label": props.label,
        "aria-checked": props.checked
      })
      .class(
        "grid size-4 shrink-0 place-items-center rounded border border-input text-current outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        props.checked !== "false" &&
          "border-primary bg-primary text-primary-foreground"
      )
      .disabled(props.disabled)
      .on(
        "click",
        ({ shift }) =>
          props.onMemberSelection?.(shift) ??
          Message.ChangedInvitationSelection({
            visible: props.visible,
            ...(props.invitationId !== undefined && {
              clicked: props.invitationId,
              shift
            })
          })
      )
      .children(
        props.checked !== "false" &&
          h.svg
            .attrs({
              viewBox: "0 0 16 16",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round",
              "stroke-linejoin": "round",
              "aria-hidden": "true"
            })
            .class("size-3")
            .children(
              h.path.attr(
                "d",
                props.checked === "mixed" ? "M3 8h10" : "m3 8 3 3 7-7"
              )
            )
      )
)

type VisibleInvitationSelection = {
  readonly visible: readonly string[]
  readonly selected: ReadonlySet<string>
}

const rosterRow = Def.fragment(
  (
    h,
    {
      row,
      kind,
      paged,
      showRole,
      showCreated,
      showStatus,
      showActions,
      selection,
      resend,
      memberChangeRevision,
      viewerMembership,
      memberSelection,
      memberRemovalWindow
    }: {
      readonly row: RosterRow
      readonly kind: RosterKind
      readonly paged: boolean
      readonly showCreated: boolean
      readonly showStatus: boolean
      readonly showRole: boolean
      readonly showActions: boolean
      readonly resend: typeof TableResend.Type
      readonly selection: VisibleInvitationSelection | undefined
      readonly viewerMembership: OrganizationPeopleSnapshot["viewerMembership"]
      readonly memberChangeRevision: number
      readonly memberSelection:
        | {
            readonly visible: readonly string[]
            readonly eligible: ReadonlySet<string>
            readonly selected: ReadonlySet<string>
          }
        | undefined
      readonly memberRemovalWindow: string | undefined
    }
  ) =>
    h.tr
      .key(row.id)
      .class(
        "border-t hover:bg-muted/50",
        (selection?.selected.has(row.id) ||
          memberSelection?.selected.has(row.id)) &&
          "bg-muted/50"
      )
      .children(
        selection !== undefined &&
          h.td.class(cell, "w-10").children(
            selectionCheckbox(h, {
              label: bulkInvitationCopy.selectRow,
              checked: selection.selected.has(row.id) ? "true" : "false",
              disabled: row.status !== "pending",
              visible: selection.visible,
              invitationId: row.id
            })
          ),
        memberSelection !== undefined &&
          h.td.class(cell, "w-10").children(
            selectionCheckbox(h, {
              label: bulkInvitationCopy.selectRow,
              checked: memberSelection.selected.has(row.id) ? "true" : "false",
              disabled: !memberSelection.eligible.has(row.id),
              visible: memberSelection.visible,
              onMemberSelection: (shift) =>
                Message.ChangedMemberSelection({
                  visible: memberSelection.visible,
                  clicked: row.id,
                  shift
                })
            })
          ),
        h.td
          .key("identity")
          .class(cell, kind === "members" && "w-full max-w-0")
          .children(
            kind === "members" &&
              MemberIdentity(h, {
                key: row.id,
                props: { name: row.primary, email: row.email }
              }),
            kind === "invitations" &&
              h.span.class("font-medium").children(row.email)
          ),
        kind === "invitations" &&
          showCreated &&
          h.td
            .class(
              cell,
              "text-xs tabular-nums whitespace-nowrap text-muted-foreground"
            )
            .children(
              h.time
                .attr("datetime", row.created)
                .children(
                  Number.isFinite(Date.parse(row.created))
                    ? invitedAt.format(new Date(row.created))
                    : "—"
                )
            ),
        showRole &&
          h.td
            .key("role")
            .class(paged ? "px-3 py-2" : cell)
            .children(
              h.span
                .attr("title", roleLabel(row.role))
                .class("block truncate")
                .children(roleLabel(row.role))
            ),
        kind === "invitations" &&
          showStatus &&
          h.td
            .class(cell)
            .children(
              h.span
                .class(
                  "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                  statusBadge[row.status] ?? "bg-muted text-muted-foreground"
                )
                .children(labelCase(row.status))
            ),
        kind === "members" &&
          h.td
            .key("actions")
            .class(cell)
            .children(
              h.div
                .class(
                  "flex items-center justify-end gap-1 [&_button[aria-haspopup=dialog]]:size-8"
                )
                .children(
                  EditMemberRolesDialog(h, {
                    key: JSON.stringify([row.id, memberChangeRevision]),
                    props: {
                      organizationId: h.props.organizationId,
                      memberId: row.id,
                      memberName: row.primary || row.email,
                      ...(h.props.roles !== undefined && {
                        roles: h.props.roles
                      })
                    },
                    onEmit: {
                      UpdatedMemberRole: ({ receipt }) =>
                        Message.ConfirmedMemberChange({
                          change: { _tag: "Role", receipt }
                        })
                    }
                  }),
                  viewerMembership?.id === row.id &&
                    viewerMembership.canLeave &&
                    MemberLeave(h, {
                      key: JSON.stringify([h.props.organizationId, row.id]),
                      props: {
                        organizationId: h.props.organizationId,
                        name: h.props.organizationName ?? h.props.organizationId
                      },
                      onEmit: { Completed: Message.Completed }
                    }),
                  viewerMembership?.id !== row.id &&
                    memberRemovalWindow !== undefined &&
                    RemoveMemberDialog(h, {
                      key: JSON.stringify([row.id, memberRemovalWindow]),
                      props: {
                        organizationId: h.props.organizationId,
                        memberId: row.id,
                        memberName: row.primary || row.email,
                        memberEmail: row.email,
                        memberRole: row.role,
                        ...(h.props.roles !== undefined && {
                          roles: h.props.roles
                        })
                      },
                      onEmit: {
                        RemovedMember: ({ receipt }) =>
                          Message.ConfirmedMemberChange({
                            change: { _tag: "Removal", receipt }
                          }),
                        ObservedRemovalCapability: ({
                          organizationId,
                          memberId,
                          canRemove
                        }) =>
                          Message.ObservedMemberRemoval({
                            scope: { organizationId, memberId, canRemove },
                            window: memberRemovalWindow
                          })
                      }
                    })
                )
            ),
        kind === "invitations" &&
          h.td
            .key("actions")
            .class(cell, "text-end")
            .children(
              h.div
                .class("flex items-start justify-end gap-2 [&_button]:size-8")
                .children(
                  row.canResend === true &&
                    row.status === "pending" &&
                    h.button
                      .attrs({
                        type: "button",
                        "aria-label": "Resend invitation",
                        title: "Resend invitation"
                      })
                      .class(
                        buttonVariants({
                          size: "icon",
                          variant: "outline",
                          class:
                            "size-8 rounded-lg [&_svg]:size-4 border-border shadow-none dark:border-input dark:bg-input/30 dark:hover:bg-input/50 hover:bg-muted hover:text-foreground"
                        })
                      )
                      .disabled(TableResend.is("Pending")(resend))
                      .on(
                        "click",
                        Message.RequestedResend({ invitationId: row.id })
                      )
                      .children(
                        h.svg
                          .attrs({
                            viewBox: "0 0 24 24",
                            fill: "none",
                            stroke: "currentColor",
                            "stroke-width": "2",
                            "stroke-linejoin": "round",
                            "stroke-linecap": "round",
                            "aria-hidden": "true"
                          })
                          .class(
                            "size-4",
                            TableResend.is("Pending")(resend) &&
                              resend.invitationId === row.id &&
                              "motion-safe:animate-spin"
                          )
                          .children(
                            TableResend.is("Pending")(resend) &&
                              resend.invitationId === row.id
                              ? h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56")
                              : [
                                  h.path.attr(
                                    "d",
                                    "M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"
                                  ),
                                  h.path.attr("d", "m21.854 2.147-10.94 10.939")
                                ]
                          )
                      ),
                  showActions &&
                    row.status === "pending" &&
                    CancelInvitation(h, {
                      key: row.id,
                      props: {
                        organizationId: h.props.organizationId,
                        invitationId: row.id
                      },
                      onEmit: {
                        CanceledInvitation: ({ receipt, restoreFocus }) =>
                          Message.CanceledInvitation({ receipt, restoreFocus })
                      }
                    })
                ),
              TableResend.is("Failed")(resend) &&
                resend.invitationId === row.id &&
                h.p
                  .attr("role", "alert")
                  .class("text-xs text-destructive")
                  .children("Could not confirm invitation renewal."),
              TableResend.is("Renewed")(resend) &&
                resend.invitationId === row.id &&
                h.p
                  .attr("role", "status")
                  .class("text-xs text-muted-foreground")
                  .children(
                    resend.deliveryConfirmed
                      ? "Invitation renewed. Email delivery confirmed."
                      : "Invitation renewed. Email delivery is not confirmed."
                  )
            )
      )
)

const filter = Def.fragment(
  (
    h,
    {
      values,
      value,
      kind,
      open,
      facetRows
    }: {
      readonly facetRows?: readonly RosterRow[]
      readonly values: readonly string[]
      readonly value: string
      readonly kind: "role" | "status"
      readonly open: boolean
    }
  ) => {
    const items = ["", ...values].map((item) => ({
      value: item || "all",
      label: item ? labelCase(item) : "All",
      checked: value === item
    }))
    return Menu(h, {
      key: kind,
      props: {
        open,
        items,
        side: "bottom",
        sideOffset: 4,
        align: "start",
        modal: false
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedFilter({ kind }),
        RequestedClose: () => Message.ClosedFilter(),
        Picked: ({ value: picked }) =>
          kind === "role"
            ? Message.FilteredRole({ role: picked === "all" ? "" : picked })
            : Message.FilteredStatus({
                status: picked === "all" ? "" : picked
              }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.children(
          menu
            .trigger({ element: h.button.id(h.id(`${kind}-filter`)) })
            .attrs({ "aria-label": `Filter by ${kind}`, value })
            .class(buttonVariants({ variant: "outline", size: "sm" }))
            .children(labelCase(kind)),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-32 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  menu.radioGroup(h.div).children(
                    items.map((item) =>
                      menu
                        .radioItem({
                          element: h.div.key(item.value),
                          value: item.value,
                          closeOnClick: true
                        })
                        .class(
                          "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-highlighted:bg-accent"
                        )
                        .children(
                          h.span
                            .class("grid size-4 place-items-center")
                            .children(
                              item.checked && organizationIcon(h, "check")
                            ),
                          item.label,
                          facetRows &&
                            item.value !== "all" &&
                            ` (${facetRows.filter((row) => (kind === "role" ? roleNames(row.role).includes(item.value) : row.status === item.value)).length})`
                        )
                    )
                  )
                )
            )
        )
    })
  }
)

const searchField = Def.fragment(
  (h, { kind, query }: { readonly kind: RosterKind; readonly query: string }) =>
    inputGroup(h, {
      class:
        "h-8 min-w-0 rounded-lg bg-transparent transition-colors [box-shadow:none] sm:w-[220px] dark:bg-input/30 focus-within:border-input focus-within:ring-0 has-[input:focus-visible]:border-ring has-[input:focus-visible]:[box-shadow:0_0_0_3px_color-mix(in_oklab,var(--ring)_50%,transparent)] [&>input]:h-8 [&>input:focus-visible]:[box-shadow:none]"
    })
      .attr("role", "group")
      .children(
        h.input
          .id(h.id("search"))
          .class(
            "h-8 w-full min-w-0 rounded-none border-0 bg-transparent py-1 pr-2.5 pl-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          )
          .attrs({
            type: "search",
            "aria-label": `Search ${kind}`,
            placeholder: "Search..."
          })
          .value(query)
          .on("input", ({ value }) =>
            Message.Searched({ query: Redacted.make(value) })
          ),
        h.label
          .attrs({ for: h.id("search"), "aria-hidden": "true" })
          .class(
            "order-first flex shrink-0 cursor-text items-center py-1.5 pl-2 text-muted-foreground"
          )
          .children(
            h.svg
              .class("size-4")
              .attrs({
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "2",
                "stroke-linecap": "round"
              })
              .children(
                h.circle.attrs({ cx: "11", cy: "11", r: "8" }),
                h.path.attr("d", "m21 21-4.35-4.35")
              )
          )
      )
)

const memberPageLabels = {
  first: "First page",
  previous: "Previous page",
  next: "Next page",
  last: "Last page"
}

const memberPageIcons = {
  first: "m11 17-5-5 5-5m7 10-5-5 5-5",
  previous: "m15 18-6-6 6-6",
  next: "m9 18 6-6-6-6",
  last: "m6 17 5-5-5-5m7 10 5-5-5-5"
}

const memberPageButton = Def.fragment(
  (
    h,
    {
      direction,
      disabled,
      page
    }: {
      readonly page: OrganizationMemberPage
      readonly direction: typeof MemberPageDirection.Type
      readonly disabled: boolean
    }
  ) =>
    button(h, {
      variant: "outline",
      size: "icon-sm",
      class: "shrink-0 [&_svg]:size-4",
      props: { disabled, focusableWhenDisabled: true },
      onPress:
        h.props.kind === "members" && h.props.pageSize !== undefined
          ? Message.MovedMemberPage({ direction })
          : Message.MovedLocalPage({
              offset: {
                first: 0,
                previous: page.offset - page.limit,
                next: page.offset + page.limit,
                last: lastMemberOffset(page)
              }[direction]
            })
    })
      // Removing a Tab stop keeps existing focus; native disabled blurs it.
      .attrs({
        tabindex: disabled ? "-1" : undefined,
        "aria-label": memberPageLabels[direction]
      })
      .children(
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
          .children(h.path.attr("d", memberPageIcons[direction]))
      )
)

const memberPageSizePicker = Def.fragment(
  (
    h,
    {
      size,
      settled,
      open
    }: {
      readonly size: number
      readonly settled: boolean
      readonly open: boolean
    }
  ) => {
    const items = memberPageSizes(h.props.pageSize ?? size).map((n) => ({
      value: String(n),
      label: String(n),
      checked: n === size
    }))
    return Menu(h, {
      key: "rows-per-page",
      props: {
        open: settled && open,
        items,
        align: "end",
        side: "bottom",
        sideOffset: 4,
        modal: false
      },
      onEmit: {
        RequestedOpen: () => (settled ? Message.OpenedPageSize() : undefined),
        RequestedClose: () => Message.ClosedPageSize(),
        Picked: ({ value }) => Message.ChangedMemberPageSize({ value }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.children(
          menu
            .trigger({ element: h.button.id(h.id("rows-per-page")) })
            .attrs({
              "aria-disabled": settled ? undefined : "true",
              tabindex: settled ? undefined : "-1"
            })
            .class(
              buttonVariants({
                size: "sm",
                variant: "outline",
                class:
                  "rounded-[min(var(--radius-md),12px)] border-border text-[0.8rem] shadow-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-disabled:opacity-50 dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
              })
            )
            .children(
              `${h.props.localization?.rowsPerPage ?? "Rows per page"}: ${size}`
            ),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "w-(--anchor-width) min-w-32 max-h-(--available-height) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  menu.radioGroup(h.div).children(
                    items.map((item) =>
                      menu
                        .radioItem({
                          element: h.div.key(item.value),
                          value: item.value,
                          closeOnClick: true
                        })
                        .class(
                          "relative flex cursor-default items-center rounded-md py-1 pr-8 pl-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                        )
                        .children(
                          item.label,
                          item.checked &&
                            h.span
                              .class(
                                "absolute right-2 grid size-4 place-items-center"
                              )
                              .children(organizationIcon(h, "check"))
                        )
                    )
                  )
                )
            )
        )
    })
  }
)

const pagination = Def.fragment(
  (
    h,
    {
      page,
      settled,
      open
    }: {
      readonly page: OrganizationMemberPage
      readonly settled: boolean
      readonly open: boolean
    }
  ) => {
    const { limit, offset, total } = page
    return h.nav
      .class(
        "flex flex-col gap-3 font-['Inter_Variable',sans-serif] sm:flex-row sm:items-center sm:justify-between"
      )
      .attr(
        "aria-label",
        h.props.kind === "members" ? "Member pages" : "Invitation pages"
      )
      .children(
        h.p
          .class("text-sm leading-[1.75] text-muted-foreground tabular-nums")
          .attr("role", "status")
          .children(
            total === 0
              ? "0 of 0"
              : `${offset + 1}–${Math.min(offset + limit, total)} of ${total}`
          ),
        h.div.class("flex flex-wrap items-center gap-2").children(
          memberPageSizePicker(h, { size: limit, settled, open }),
          h.span
            .class(
              "text-sm text-muted-foreground tabular-nums whitespace-nowrap"
            )
            .children(
              (h.props.localization?.pageOf ?? "Page {{page}} of {{pages}}")
                .replace("{{page}}", String(Math.floor(offset / limit) + 1))
                .replace(
                  "{{pages}}",
                  String(Math.max(1, Math.ceil(total / limit)))
                )
            ),
          memberPageButton(h, {
            page,
            direction: "first",
            disabled: !settled || offset === 0
          }),
          memberPageButton(h, {
            page,
            direction: "previous",
            disabled: !settled || offset === 0
          }),
          memberPageButton(h, {
            page,
            direction: "next",
            disabled: !settled || offset + limit >= total
          }),
          memberPageButton(h, {
            page,
            direction: "last",
            disabled: !settled || offset + limit >= total
          })
        )
      )
  }
)

const loadingMembersTable = Def.fragment((h) =>
  h.div.class("flex min-w-0 flex-col gap-3").children(
    h.span.class("sr-only").children("Loading members…"),
    h.select
      .class(
        inputVariants({ size: "sm" }),
        "w-auto min-w-28 self-start disabled:opacity-50"
      )
      .attr("aria-label", "Filter by role")
      .disabled(true)
      .children(h.option.children("All roles")),
    h.div.class(tableFrame).children(
      h.table
        .attr("aria-label", heading.members)
        .class(tableClass)
        .children(
          h.thead.children(
            h.tr.children(
              Array.map(columns.members, (column) =>
                tableHeader(h, {
                  column,
                  sorting: [],
                  sortable: false
                })
              )
            )
          ),
          h.tbody.children(
            h.tr
              .attr("aria-hidden", "true")
              .class("border-t")
              .children(
                h.td
                  .class("px-3 py-2")
                  .children(
                    h.div
                      .class(
                        "flex items-center gap-3 motion-safe:animate-pulse"
                      )
                      .children(
                        h.span.class("size-8 shrink-0 rounded-full bg-muted"),
                        h.div
                          .class("grid min-w-0 gap-1")
                          .children(
                            h.span.class(
                              "h-3 w-24 max-w-full rounded-sm bg-muted"
                            ),
                            h.span.class(
                              "h-2.5 w-32 max-w-full rounded-sm bg-muted"
                            )
                          )
                      )
                  ),
                h.td
                  .class("px-3 py-2")
                  .children(
                    h.span.class(
                      "block h-4 w-12 rounded-full bg-muted motion-safe:animate-pulse"
                    )
                  )
              )
          )
        )
    )
  )
)

const memberColumns = Def.fragment(
  (h, filters: typeof model.Type, kind: RosterKind) => {
    const items = [
      { value: "role", label: "Role", checked: filters.showRole },
      ...(kind === "invitations"
        ? [
            {
              value: "created",
              label: "Invited at",
              checked: filters.showCreated
            },
            { value: "status", label: "Status", checked: filters.showStatus }
          ]
        : [])
    ]
    return Menu(h, {
      key: "member-columns",
      props: {
        open: filters.columnsOpen,
        items,
        side: "bottom",
        sideOffset: 4,
        align: "end",
        modal: false
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedColumns(),
        RequestedClose: () => Message.DismissedColumns(),
        Picked: ({ value }) =>
          value === "role" || value === "created" || value === "status"
            ? Message.ToggledColumn({ column: value })
            : undefined,
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.class("ms-auto").children(
          menu
            .trigger({ element: h.button.id(h.id("columns")) })
            .class(buttonVariants({ variant: "outline", size: "sm" }))
            .children(organizationIcon(h, "settings"), "Columns"),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-32 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  items.map(({ value, label, checked }) =>
                    menu
                      .checkboxItem({
                        element: h.div,
                        value,
                        closeOnClick: true
                      })
                      .class(
                        "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent"
                      )
                      .children(
                        h.span
                          .class("grid size-4 shrink-0 place-items-center")
                          .children(checked && organizationIcon(h, "check")),
                        label
                      )
                  )
                )
            )
        )
    })
  }
)

const bulkHeaderChecked = (checked: number, visible: number) => {
  if (checked === 0) return "false"
  return checked === visible ? "true" : "mixed"
}

const inviteAction = Def.fragment((h, snapshot: OrganizationPeopleSnapshot) => {
  const { organizationId, roles, kind } = h.props

  return (
    !h.props.hideInvite &&
    snapshot.canInvite &&
    InviteMemberDialog(h, {
      key: organizationId,
      props: {
        organizationId,
        ...(h.props.inviteInEmptyState && { className: "mt-4" }),
        ...(roles !== undefined && { roles }),
        ...(snapshot.allowMultipleRoles === true && {
          allowMultipleRoles: true
        }),
        ...(snapshot.assignableRoles !== undefined && {
          assignableRoles: snapshot.assignableRoles
        }),
        disabled:
          kind === "members"
            ? snapshot.capacity?.membershipFull === true
            : snapshot.capacity?.invitationLimitReached === true,
        invitationLimitReached:
          snapshot.capacity?.invitationLimitReached === true
      },
      onEmit: {
        InvitationCreated: ({ receipt }) =>
          Message.CreatedInvitation({ receipt })
      }
    })
  )
})

const loadedTable = Def.fragment(
  (
    h,
    {
      snapshot,
      filters,
      kind
    }: {
      readonly snapshot: OrganizationPeopleSnapshot
      readonly filters: typeof model.Type
      readonly kind: RosterKind
    }
  ) => {
    const rows = rowsFor(snapshot, kind)
    const headings: readonly [Column, ...Column[]] = columns[kind]

    const paging = filters.paging
    const sorting: PeopleSort =
      paging === null
        ? filters.sorting
        : serverSorting(paging.request.sortDirection)
    const { showRole, showStatus, showCreated } = filters
    const showActions =
      kind === "invitations" && h.props.canCancelInvitation === true
    const visibleHeadings = headings.filter(
      ({ key }) =>
        (key !== "role" || showRole) &&
        (key !== "created" || showCreated) &&
        (key !== "status" || showStatus)
    )
    const filtered = paging === null ? matchingRows(rows, filters) : rows
    const localPage = {
      limit: filters.localLimit,
      offset: Math.min(
        filters.localOffset,
        lastMemberOffset({
          limit: filters.localLimit,
          total: filtered.length
        })
      ),
      total: filtered.length
    }
    const roleValue = paging?.request.role ?? filters.role
    const matching =
      paging === null
        ? filtered.slice(localPage.offset, localPage.offset + localPage.limit)
        : filtered
    const bulk = filters.bulkCancellation
    const selectable = showActions
      ? Array.filter(rows, ({ status }) => status === "pending")
      : []
    const eligible = new Set(Array.map(selectable, ({ id }) => id))
    const selected = new Set(
      Array.filter(bulk.selected, (id) => eligible.has(id))
    )
    const visible = showActions
      ? Array.map(
          Array.filter(matching, ({ id }) => eligible.has(id)),
          ({ id }) => id
        )
      : []
    const visibleSelected = visible.filter((id) => selected.has(id)).length
    const allChecked = bulkHeaderChecked(visibleSelected, visible.length)
    const selection = showActions ? { selected, visible } : undefined
    const memberBulk = filters.bulkMemberSelection
    const memberWindow = kind === "members" ? removalWindow(filters) : undefined
    const memberEligible = new Set(
      eligibleMemberIds(
        filters,
        Array.map(
          rows.filter(({ id }) => id !== snapshot.viewerMembership?.id),
          ({ id }) => id
        )
      )
    )
    const selectedMembers = Array.filter(memberBulk.selected, (id) =>
      memberEligible.has(id)
    )
    const visibleEligibleMembers = Array.map(
      Array.filter(matching, ({ id }) => memberEligible.has(id)),
      ({ id }) => id
    )
    const memberSelection =
      memberWindow !== undefined && memberEligible.size > 0
        ? {
            visible: visibleEligibleMembers,
            eligible: memberEligible,
            selected: new Set(selectedMembers)
          }
        : undefined
    const emptyCopy =
      Array.isReadonlyArrayEmpty(rows) && paging?.request.role === undefined
        ? `No ${kind} yet.`
        : `No matching ${kind}.`
    return h.div.class("flex flex-col gap-4").children(
      h.div.class("flex flex-wrap items-center gap-3").children(
        paging === null &&
          searchField(h, { kind, query: Redacted.value(filters.query) }),
        paging === null
          ? filter(h, {
              values: options(
                Array.flatMap(rows, ({ role }) => roleNames(role))
              ),
              facetRows: matchingRows(rows, { ...filters, role: "" }),
              open: filters.openFilter === "role",
              value: filters.role,
              kind: "role"
            })
          : h.div.class("min-w-0 grow").children(
              filter(h, {
                values: OrganizationInvitationRoleSchema.literals,
                open: filters.openFilter === "role",
                value: paging.request.role ?? "",
                kind: "role"
              })
            ),

        kind === "invitations" &&
          filter(h, {
            values: ["pending", "accepted", "rejected", "canceled"],
            facetRows: matchingRows(rows, { ...filters, status: "" }),
            open: filters.openFilter === "status",
            value: filters.status,
            kind: "status"
          }),
        memberColumns(h, filters, kind)
      ),
      (roleValue !== "" || filters.status !== "") &&
        h.div.class("flex flex-wrap gap-2").children(
          roleValue !== "" &&
            h.button
              .attr("type", "button")
              .attr("aria-label", "Clear role filter")
              .class(badge)
              .on("click", Message.FilteredRole({ role: "" }))
              .children(labelCase(roleValue), " ×"),
          filters.status !== "" &&
            h.button
              .attr("type", "button")
              .attr("aria-label", "Clear status filter")
              .class(badge)
              .on("click", Message.FilteredStatus({ status: "" }))
              .children(labelCase(filters.status), " ×")
        ),
      showActions &&
        selected.size > 0 &&
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.span
            .class("text-sm text-muted-foreground tabular-nums")
            .children(`${selected.size} selected`),
          h.button
            .ref(bulkTriggerRef)
            .attrs({
              type: "button",
              "aria-haspopup": "dialog",
              "aria-expanded": BulkInvitationPhase.is("Selecting")(bulk.phase)
                ? "false"
                : "true"
            })
            .class(buttonVariants({ size: "sm", variant: "destructive" }))
            .on("click", Message.OpenedBulkCancellation())
            .children(bulkInvitationIcon(h), bulkInvitationCopy.action)
        ),
      showActions &&
        !BulkInvitationPhase.is("Selecting")(bulk.phase) &&
        BulkInvitationDialog(h, {
          key: "bulk-invitation-confirmation",
          props: {
            count: BulkInvitationPhase.is("Pending")(bulk.phase)
              ? bulk.phase.invitationIds.length
              : selected.size,
            pending: BulkInvitationPhase.is("Pending")(bulk.phase)
          },
          onEmit: {
            DismissedBulkCancellation: () =>
              Message.DismissedBulkCancellation(),
            ConfirmedBulkCancellation: () => Message.ConfirmedBulkCancellation()
          }
        }),
      kind === "members" &&
        memberSelection !== undefined &&
        selectedMembers.length > 0 &&
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.span
            .class("text-sm text-muted-foreground tabular-nums")
            .children(`${selectedMembers.length} selected`),
          h.button
            .ref(bulkMemberTriggerRef)
            .attrs({
              type: "button",
              "aria-haspopup": "dialog",
              "aria-expanded": BulkMemberPhase.is("Selecting")(memberBulk.phase)
                ? "false"
                : "true"
            })
            .class(buttonVariants({ size: "sm", variant: "destructive" }))
            .on("click", Message.OpenedBulkRemoval())
            .children(bulkInvitationIcon(h), bulkMemberCopy.action)
        ),
      kind === "members" &&
        !BulkMemberPhase.is("Selecting")(memberBulk.phase) &&
        BulkRemoveMembers(h, {
          props: {
            count: BulkMemberPhase.is("Pending")(memberBulk.phase)
              ? memberBulk.phase.memberIds.length
              : selectedMembers.length,
            pending: BulkMemberPhase.is("Pending")(memberBulk.phase)
          },
          onEmit: {
            DismissedBulkRemoval: () => Message.DismissedBulkRemoval(),
            ConfirmedBulkRemoval: () => Message.ConfirmedBulkRemoval()
          }
        }),
      h.div
        // Scroll offsets are rounded; allow the final fractional column edge to clear the frame.
        .class(tableFrame, kind === "invitations" && "max-sm:pe-px")
        .children(
          h.table
            .attr("aria-label", heading[kind])
            .class(tableClass)
            .children(
              h.thead.children(
                h.tr.children(
                  showActions &&
                    h.th
                      .attr("scope", "col")
                      .class(cell, "w-10")
                      .children(
                        selectionCheckbox(h, {
                          label: bulkInvitationCopy.selectAll,
                          checked: allChecked,
                          disabled: visible.length === 0,
                          visible
                        })
                      ),
                  memberSelection !== undefined &&
                    h.th
                      .attr("scope", "col")
                      .class(cell, "w-10")
                      .children(
                        selectionCheckbox(h, {
                          label: bulkInvitationCopy.selectAll,
                          checked: bulkHeaderChecked(
                            memberSelection.visible.filter((id) =>
                              memberSelection.selected.has(id)
                            ).length,
                            memberSelection.visible.length
                          ),
                          disabled: memberSelection.visible.length === 0,
                          visible: memberSelection.visible,
                          onMemberSelection: () =>
                            Message.ChangedMemberSelection({
                              visible: memberSelection.visible
                            })
                        })
                      ),
                  Array.map(visibleHeadings, (header) =>
                    tableHeader(h, {
                      column: header,
                      sorting,
                      sortable: paging === null || header.key === "role"
                    }).class(
                      kind === "members" && header.key === "role" && "w-px"
                    )
                  ),
                  h.th
                    .attr("scope", "col")
                    .class(
                      cell,
                      "text-end font-medium",
                      kind === "members" && "w-px whitespace-nowrap"
                    )
                    .children("Actions")
                )
              ),
              h.tbody.children(
                Array.match(matching, {
                  onEmpty: () =>
                    h.tr.children(
                      h.td
                        .attr(
                          "colspan",
                          String(
                            visibleHeadings.length +
                              1 +
                              Number(showActions) +
                              Number(memberSelection !== undefined)
                          )
                        )
                        .class("border-t p-6 text-center text-muted-foreground")
                        .children(
                          emptyCopy,
                          kind === "invitations" &&
                            h.props.inviteInEmptyState === true &&
                            Array.isReadonlyArrayEmpty(rows) &&
                            inviteAction(h, snapshot)
                        )
                    ),
                  onNonEmpty: (visibleRows) =>
                    Array.map(visibleRows, (row) =>
                      rosterRow(h, {
                        row,
                        kind,
                        paged: paging !== null,
                        showRole,
                        showCreated,
                        showStatus,
                        showActions,
                        selection,
                        viewerMembership: snapshot.viewerMembership,
                        resend: filters.resend,
                        memberChangeRevision: filters.memberChangeRevision,
                        memberSelection,
                        memberRemovalWindow: memberBulk.uncertain.includes(
                          row.id
                        )
                          ? undefined
                          : memberWindow
                      })
                    )
                })
              )
            )
        ),
      paging === null
        ? localPage.total > 0 &&
            pagination(h, {
              page: localPage,
              settled: true,
              open: filters.pageSizeOpen
            })
        : snapshot.memberPage !== undefined &&
            snapshot.memberPage.total > 0 &&
            pagination(h, {
              page: snapshot.memberPage,
              open: filters.pageSizeOpen,
              settled: MemberPagePhase.is("Settled")(paging.phase)
            })
    )
  }
)

const isStaticRole = Schema.is(OrganizationInvitationRoleSchema)
const cancellationFeedbackRef = Html.ref("CancellationFeedback", "p")
const memberChangeFeedbackRef = Html.ref("MemberRoleFeedback", "p")

function eligibleBulkInvitationIds(
  props: {
    readonly organizationId: string
    readonly kind: RosterKind
    readonly canCancelInvitation?: boolean
    readonly state?: typeof PeopleState.Type
  },
  current: typeof model.Type
): readonly string[] {
  if (props.kind !== "invitations" || !props.canCancelInvitation) return []
  const state = props.state ?? current.state
  if (!PeopleState.is("Ready")(state)) return []
  const snapshot = Redacted.value(state.snapshot)
  if (snapshot.organizationId !== props.organizationId) return []
  return applyCancellationRefresh(snapshot, current.cancellation)
    .invitations.filter(({ status }) => status === "pending")
    .map(({ id }) => id)
}

function applyMemberChanges(
  snapshot: OrganizationPeopleSnapshot,
  filters: typeof model.Type
) {
  const { refreshedMemberRows, removedMemberIds } = filters
  if (refreshedMemberRows === null && removedMemberIds.length === 0)
    return snapshot
  const removedIds = new Set(removedMemberIds)
  const { viewerMembership: _previous, ...rest } = snapshot
  const latest =
    refreshedMemberRows === null
      ? snapshot
      : Redacted.value(refreshedMemberRows)
  return {
    ...rest,
    ...(latest.viewerMembership && {
      viewerMembership: latest.viewerMembership
    }),
    members: Array.filter(latest.members, ({ id }) => !removedIds.has(id))
  }
}

function memberChangeCopy(
  kind: NonNullable<typeof model.Type.lastMemberChange>,
  outcome: typeof BulkMemberSelection.Type.outcome
) {
  if (kind === "bulk") return outcome === null ? "" : bulkMemberOutcome(outcome)
  return kind === "removal" ? memberRemovalCopy.success : memberRoleCopy.success
}

function removalWindow(current: typeof model.Type) {
  if (
    current.paging !== null &&
    !MemberPagePhase.is("Settled")(current.paging.phase)
  )
    return undefined
  return JSON.stringify([
    current.memberChangeRevision,
    current.paging?.revision ?? 0
  ])
}

function eligibleMemberIds(
  current: typeof model.Type,
  memberIds: readonly string[]
) {
  if (current.memberRemovalGrants.window !== removalWindow(current)) return []
  const present = new Set(memberIds)
  const uncertain = new Set(current.bulkMemberSelection.uncertain)
  return Array.filter(
    current.memberRemovalGrants.ids,
    (id) => present.has(id) && !uncertain.has(id)
  )
}

function loadedMemberIds(
  props: {
    readonly kind: RosterKind
    readonly organizationId: string
    readonly state?: typeof PeopleState.Type
  },
  current: typeof model.Type
): readonly string[] {
  if (props.kind !== "members") return []
  const state =
    current.paging === null ? (props.state ?? current.state) : current.state
  if (!PeopleState.is("Ready")(state)) return []
  const snapshot = Redacted.value(state.snapshot)
  if (snapshot.organizationId !== props.organizationId) return []
  const latest = applyMemberChanges(snapshot, current)
  return Array.map(
    latest.members.filter(({ id }) => id !== latest.viewerMembership?.id),
    ({ id }) => id
  )
}

function selectedMemberTargets(
  props: Parameters<typeof loadedMemberIds>[0],
  current: typeof model.Type
) {
  const eligible = new Set(
    eligibleMemberIds(current, loadedMemberIds(props, current))
  )
  return Array.filter(current.bulkMemberSelection.selected, (id) =>
    eligible.has(id)
  )
}

export const OrganizationRoster = Def.make({
  init: ($) => {
    const { kind, pageSize, organizationId } = $.props
    const paging =
      kind === "members" && pageSize !== undefined
        ? nextMemberRead({ limit: pageSize, offset: 0 }, 0)
        : null
    const initialized = $.set({
      state: PeopleState.Loading(),
      paging,
      query: Redacted.make(""),
      role: "",
      status: "",
      sorting: [],
      columnsTouched: false,
      openFilter: null,
      columnsOpen: false,
      pageSizeOpen: false,
      showRole: true,
      showCreated: true,
      showStatus: true,
      localOffset: 0,
      localLimit: 10,
      cancellation: emptyCancellationRefresh,
      singleCancellations: 0,
      createdFromEmpty: false,
      resend: TableResend.Idle(),
      bulkCancellation: emptyBulkInvitationSelection,
      memberChangeRevision: 0,
      lastMemberChange: null,
      memberAnnouncementRevision: 0,
      bulkMemberSelection: emptyBulkMemberSelection,
      memberRemovalGrants: { window: "", ids: [] },
      removedMemberIds: [],
      memberOnlyPageRevision: null,
      refreshedMemberRows: null,
      memberRefreshFailed: false
    }).run(
      ReadColumns.make({ kind }).pipe(
        Command.map((preferences) =>
          Message.ReadColumnPreferences({ columns: preferences })
        )
      )
    )
    if (paging !== null)
      return initialized.run(readMemberPage(organizationId, paging))
    return $.props.state === undefined
      ? initialized.run(readPeople(organizationId))
      : initialized
  },
  update: {
    Completed: ($, event) =>
      $.props.kind === "members" &&
      event.organizationId === $.props.organizationId
        ? $.emit(RosterEvent.Completed(event))
        : $,
    OpenedFilter: ($, { kind }) =>
      $.evolve({ openFilter: kind, columnsOpen: false }),
    ClosedFilter: ($) => $.evolve({ openFilter: null }),
    OpenedColumns: ($) => $.evolve({ columnsOpen: true, openFilter: null }),

    DismissedColumns: ($) => $.evolve({ columnsOpen: false }),

    ReadColumnPreferences: ($, { columns: preferences }) =>
      $.model.columnsTouched ? $ : $.evolve(preferences),
    SavedColumnPreferences: ($) => $,
    ToggledColumn: ($, { column }) => {
      if (!$.model.columnsOpen) return $
      const key = {
        role: "showRole",
        created: "showCreated",
        status: "showStatus"
      } as const
      const { showRole, showStatus, showCreated } = $.model
      const preferences = {
        showRole,
        showStatus,
        showCreated,
        [key[column]]: !$.model[key[column]]
      }
      return $.evolve({
        ...preferences,
        columnsTouched: true,
        columnsOpen: false
      }).run(
        SaveColumns.make({ kind: $.props.kind, columns: preferences }).pipe(
          Command.map(() => Message.SavedColumnPreferences())
        )
      )
    },
    MovedLocalPage: ($, { offset }) =>
      $.model.paging === null && offset >= 0
        ? $.evolve({ localOffset: offset })
        : $,

    SettledRead: ($, { result }) =>
      $.evolve({
        state: () => peopleStateFrom(result, $.props.organizationId)
      }),

    SettledMemberRead: ($, { revision, result }) => {
      const { paging, state } = $.model
      const { organizationId } = $.props
      if (
        paging === null ||
        paging.revision !== revision ||
        !MemberPagePhase.is("Pending")(paging.phase)
      )
        return $

      const nextState = peopleStateFrom(result, organizationId)
      const memberOnlyRefresh = $.model.memberOnlyPageRevision === revision
      const retainedFailure = (message: string) =>
        $.evolve({
          paging: () =>
            evolve(paging, { phase: MemberPagePhase.Failed({ message }) })
        })
      if (PeopleState.is("Failed")(nextState)) {
        const failed = retainedFailure(nextState.message)
        if (
          PeopleResult.is("Unavailable")(result) ||
          PeopleResult.is("Loaded")(result)
        )
          return failed
        const cleared = failed.evolve({ state: nextState })
        return memberOnlyRefresh
          ? cleared
          : cleared.emit(RosterEvent.ObservedPagedPeople({ state: nextState }))
      }
      if (!PeopleState.is("Ready")(nextState)) return $

      const { memberPage } = Redacted.value(nextState.snapshot)
      const { limit, offset } = paging.request
      if (memberPage?.limit !== limit || memberPage.offset !== offset) {
        return retainedFailure("Could not load organization people.")
      }
      const lastOffset = lastMemberOffset(memberPage)
      if (offset > lastOffset) {
        const clamped = nextMemberRead(
          evolve(paging.request, { offset: lastOffset }),
          revision
        )
        const reading = $.evolve({
          paging: () => clamped,
          state: () => retainMemberWindow(state, nextState)
        }).run(readMemberPage(organizationId, clamped))
        return memberOnlyRefresh
          ? reading.evolve({ memberOnlyPageRevision: clamped.revision })
          : reading.emit(RosterEvent.ObservedPagedPeople({ state: nextState }))
      }
      const settled = $.evolve({
        paging: () => evolve(paging, { phase: MemberPagePhase.Settled() }),
        state: nextState,
        memberOnlyPageRevision: null
      })
      return memberOnlyRefresh
        ? settled
        : settled.emit(RosterEvent.ObservedPagedPeople({ state: nextState }))
    },

    RetriedRead: ($) => {
      const { paging } = $.model
      if (paging === null)
        return $.evolve({ state: PeopleState.Loading() }).run(
          readPeople($.props.organizationId)
        )
      if (!MemberPagePhase.is("Failed")(paging.phase)) return $
      const pending = nextMemberRead(paging.request, paging.revision)
      return $.evolve({
        paging: pending,
        memberOnlyPageRevision:
          $.model.memberOnlyPageRevision === paging.revision
            ? pending.revision
            : null
      }).run(readMemberPage($.props.organizationId, pending))
    },

    MovedMemberPage: ($, { direction }) => {
      const { paging, state } = $.model
      if (
        paging === null ||
        !MemberPagePhase.is("Settled")(paging.phase) ||
        !PeopleState.is("Ready")(state)
      )
        return $
      const { memberPage } = Redacted.value(state.snapshot)
      if (memberPage === undefined) return $
      const { offset, limit, total } = memberPage
      const offsets = {
        first: 0,
        previous: offset - limit,
        next: offset + limit,
        last: lastMemberOffset(memberPage)
      }
      const nextOffset = offsets[direction]
      if (nextOffset === offset || nextOffset < 0 || nextOffset >= total)
        return $
      const pending = nextMemberRead(
        evolve(paging.request, { offset: nextOffset }),
        paging.revision
      )
      return $.evolve({ paging: () => pending }).run(
        readMemberPage($.props.organizationId, pending)
      )
    },

    ChangedMemberPageSize: ($, { value }) => {
      const { paging, state } = $.model
      const { organizationId, pageSize } = $.props
      if (paging === null) {
        const limit = Number(value)
        return memberPageSizes(10).includes(limit)
          ? $.evolve({ localLimit: limit, localOffset: 0, pageSizeOpen: false })
          : $
      }
      if (
        pageSize === undefined ||
        !MemberPagePhase.is("Settled")(paging.phase) ||
        !PeopleState.is("Ready")(state)
      )
        return $
      const limit = Number(value)
      if (
        value !== String(limit) ||
        !memberPageSizes(pageSize).includes(limit) ||
        limit === paging.request.limit
      )
        return $
      const pending = nextMemberRead(
        evolve(paging.request, { limit, offset: 0 }),
        paging.revision
      )
      return $.evolve({ paging: () => pending, pageSizeOpen: false }).run(
        readMemberPage(organizationId, pending)
      )
    },

    OpenedPageSize: ($) => $.evolve({ pageSizeOpen: true }),
    ClosedPageSize: ($) => $.evolve({ pageSizeOpen: false }),

    RequestedResend: ($, { invitationId }) => {
      if (
        $.props.kind !== "invitations" ||
        TableResend.is("Pending")($.model.resend)
      )
        return $
      const state = $.props.state ?? $.model.state
      if (!PeopleState.is("Ready")(state)) return $
      const snapshot = Redacted.value(state.snapshot)
      const { organizationId } = $.props
      if (snapshot.organizationId !== organizationId) return $
      const eligible = applyCancellationRefresh(
        snapshot,
        $.model.cancellation
      ).invitations.some(
        (row) =>
          row.id === invitationId &&
          row.status === "pending" &&
          row.canResend === true
      )
      if (!eligible) return $
      const target = { organizationId, invitationId }
      return $.evolve({ resend: TableResend.Pending(target) }).run(
        ResendOrganizationInvitation.make(target).pipe(
          Command.map((result) => Message.SettledResend({ ...target, result }))
        )
      )
    },
    SettledResend: ($, { organizationId, invitationId, result }) =>
      organizationId !== $.props.organizationId
        ? $
        : $.evolve({
            resend: () =>
              settleTableResend(
                $.model.resend,
                organizationId,
                invitationId,
                result
              )
          }),
    ObservedMemberRemoval: ($, { scope, window }) => {
      if (
        $.props.kind !== "members" ||
        scope.organizationId !== $.props.organizationId ||
        window !== removalWindow($.model) ||
        !loadedMemberIds($.props, $.model).includes(scope.memberId)
      )
        return $
      const current =
        $.model.memberRemovalGrants.window === window
          ? $.model.memberRemovalGrants.ids
          : []
      if (
        scope.canRemove === current.includes(scope.memberId) &&
        $.model.memberRemovalGrants.window === window
      )
        return $
      const ids = scope.canRemove
        ? [...current, scope.memberId]
        : Array.filter(current, (id) => id !== scope.memberId)
      return $.evolve({ memberRemovalGrants: { window, ids } })
    },

    ChangedMemberSelection: ($, { visible, clicked, shift }) => {
      if ($.props.kind !== "members" || removalWindow($.model) === undefined)
        return $
      const present = loadedMemberIds($.props, $.model)
      const presentSet = new Set(present)
      const eligible = eligibleMemberIds($.model, present)
      const retained =
        $.model.paging === null
          ? []
          : Array.filter(
              $.model.bulkMemberSelection.selected,
              (id) => !presentSet.has(id)
            )
      return $.evolve({
        bulkMemberSelection: (previous) =>
          selectMemberRows(previous, {
            visible: Array.filter(visible, (id) => presentSet.has(id)),
            eligible: [...eligible, ...retained],
            ...(clicked !== undefined && { clicked }),
            ...(shift !== undefined && { shift })
          })
      })
    },

    OpenedBulkRemoval: ($) => {
      const { bulkMemberSelection } = $.model
      if (
        !BulkMemberPhase.is("Selecting")(bulkMemberSelection.phase) ||
        selectedMemberTargets($.props, $.model).length === 0
      )
        return $
      return $.evolve({
        bulkMemberSelection: {
          ...bulkMemberSelection,
          phase: BulkMemberPhase.Confirming()
        }
      })
    },

    DismissedBulkRemoval: ($) => {
      const { bulkMemberSelection } = $.model
      if (!BulkMemberPhase.is("Confirming")(bulkMemberSelection.phase)) return $
      const focus =
        selectedMemberTargets($.props, $.model).length === 0
          ? HtmlCommand.focus(memberChangeFeedbackRef, () =>
              Message.FocusedMemberChangeFeedback()
            )
          : HtmlCommand.focus(bulkMemberTriggerRef, () =>
              Message.FocusedMemberChangeFeedback()
            )
      return $.evolve({
        bulkMemberSelection: {
          ...bulkMemberSelection,
          phase: BulkMemberPhase.Selecting()
        }
      }).run(focus)
    },

    ConfirmedBulkRemoval: ($) => {
      const { bulkMemberSelection } = $.model
      if (!BulkMemberPhase.is("Confirming")(bulkMemberSelection.phase)) return $
      const memberIds = selectedMemberTargets($.props, $.model)
      if (memberIds.length === 0) return $
      return $.evolve({
        bulkMemberSelection: {
          ...bulkMemberSelection,
          phase: BulkMemberPhase.Pending({ memberIds })
        }
      }).run(
        RemoveSelectedMembers.make({
          organizationId: $.props.organizationId,
          memberIds
        }).pipe(
          Command.map((results) =>
            Message.ConfirmedMemberChange({
              change: { _tag: "BulkRemoval", results }
            })
          )
        )
      )
    },

    ConfirmedMemberChange: ($, { change }) => {
      const { organizationId, kind } = $.props
      const {
        paging,
        memberChangeRevision,
        bulkMemberSelection,
        removedMemberIds
      } = $.model
      if (kind !== "members") return $
      const focus = HtmlCommand.focus(memberChangeFeedbackRef, () =>
        Message.FocusedMemberChangeFeedback()
      )
      const announcement = $.model.memberAnnouncementRevision + 1
      let added: readonly string[] = []
      let lastMemberChange: "role" | "removal" | "bulk"
      let selection = bulkMemberSelection
      let grants = $.model.memberRemovalGrants
      if (MemberChange.is("BulkRemoval")(change)) {
        if (!BulkMemberPhase.is("Pending")(bulkMemberSelection.phase)) return $
        const settled = settleMemberRemovals(
          bulkMemberSelection,
          organizationId,
          change.results
        )
        if (settled === undefined) return $
        const attempted = new Set(bulkMemberSelection.phase.memberIds)
        selection = settled.selection
        grants = {
          ...grants,
          ids: Array.filter(grants.ids, (id) => !attempted.has(id))
        }
        added = Array.map(settled.receipts, ({ memberId }) => memberId)
        lastMemberChange = "bulk"
        if (added.length === 0) {
          return $.evolve({
            lastMemberChange,
            memberAnnouncementRevision: announcement,
            bulkMemberSelection: selection,
            memberRemovalGrants: grants
          }).run(focus)
        }
      } else {
        if (change.receipt.organizationId !== organizationId) return $
        lastMemberChange = MemberChange.is("Removal")(change)
          ? "removal"
          : "role"
        if (MemberChange.is("Removal")(change)) {
          const { memberId } = change.receipt
          if (removedMemberIds.includes(memberId)) return $
          added = [memberId]
          selection = {
            ...selection,
            selected: Array.filter(selection.selected, (id) => id !== memberId),
            anchor: selection.anchor === memberId ? null : selection.anchor
          }
        }
      }
      const revision = memberChangeRevision + 1
      const updated = $.evolve({
        memberChangeRevision: revision,
        memberAnnouncementRevision: announcement,
        lastMemberChange,
        bulkMemberSelection: selection,
        memberRemovalGrants: grants,
        removedMemberIds: [...removedMemberIds, ...added],
        memberRefreshFailed: false
      }).run(focus)
      if (paging !== null) {
        const next = nextMemberRead(paging.request, paging.revision)
        return updated
          .evolve({ paging: next, memberOnlyPageRevision: next.revision })
          .run(readMemberPage(organizationId, next))
      }
      return updated.run(
        ReadOrganizationPeople.make({ organizationId }).pipe(
          Command.map((result) =>
            Message.RefreshedMemberRoster({ revision, result })
          )
        )
      )
    },

    RefreshedMemberRoster: ($, { revision, result }) => {
      if (
        revision !== $.model.memberChangeRevision ||
        $.props.kind !== "members"
      )
        return $
      if (!PeopleResult.is("Loaded")(result))
        return $.evolve({ memberRefreshFailed: true })
      const { organizationId, members, viewerMembership } = Redacted.value(
        result.snapshot
      )
      if (organizationId !== $.props.organizationId)
        return $.evolve({ memberRefreshFailed: true })
      return $.evolve({
        refreshedMemberRows: Redacted.make({
          members,
          ...(viewerMembership && { viewerMembership })
        }),
        memberRefreshFailed: false
      })
    },

    FocusedMemberChangeFeedback: ($) => $,

    CreatedInvitation: ($, { receipt }) =>
      $.evolve({
        state: (state) => recordInvitation(state, receipt),
        createdFromEmpty:
          $.props.kind === "invitations" && $.props.inviteInEmptyState === true
      }).emit(RosterEvent.InvitationCreated({ receipt })),

    CanceledInvitation: ($, { receipt, restoreFocus }) => {
      if (
        $.props.kind !== "invitations" ||
        $.props.canCancelInvitation !== true
      ) {
        return $
      }
      const { organizationId } = $.props
      const { cancellation } = $.model
      const next = recordCancellation(cancellation, organizationId, receipt)
      if (next === cancellation) return $
      const refreshed = $.evolve({
        cancellation: next,
        singleCancellations: (count) => count + 1
      }).run(refreshCanceledInvitations(organizationId, next.revision))
      return restoreFocus
        ? refreshed.run(
            HtmlCommand.focus(cancellationFeedbackRef, () =>
              Message.FocusedCancellationFeedback()
            )
          )
        : refreshed
    },

    RefreshedCancellation: ($, message) =>
      $.evolve({
        cancellation: (previous) =>
          settleCancellationRefresh(previous, $.props.organizationId, message)
      }),

    FocusedCancellationFeedback: ($) => $,

    ChangedInvitationSelection: ($, { visible, clicked, shift }) =>
      $.evolve({
        bulkCancellation: (previous) =>
          selectBulkRows(previous, {
            eligible: eligibleBulkInvitationIds($.props, $.model),
            visible,
            ...(clicked !== undefined && { clicked }),
            ...(shift !== undefined && { shift })
          })
      }),

    OpenedBulkCancellation: ($) => {
      const { bulkCancellation } = $.model
      if (!BulkInvitationPhase.is("Selecting")(bulkCancellation.phase)) return $
      const eligible = eligibleBulkInvitationIds($.props, $.model)
      if (!bulkCancellation.selected.some((id) => eligible.includes(id)))
        return $
      return $.evolve({
        bulkCancellation: {
          ...bulkCancellation,
          phase: BulkInvitationPhase.Confirming()
        }
      })
    },

    DismissedBulkCancellation: ($) => {
      const { bulkCancellation } = $.model
      if (!BulkInvitationPhase.is("Confirming")(bulkCancellation.phase))
        return $
      return $.evolve({
        bulkCancellation: {
          ...bulkCancellation,
          phase: BulkInvitationPhase.Selecting()
        }
      }).run(
        HtmlCommand.focus(bulkTriggerRef, () =>
          Message.FocusedCancellationFeedback()
        )
      )
    },

    ConfirmedBulkCancellation: ($) => {
      const { bulkCancellation } = $.model
      if (!BulkInvitationPhase.is("Confirming")(bulkCancellation.phase))
        return $
      const eligible = new Set(eligibleBulkInvitationIds($.props, $.model))
      const invitationIds = bulkCancellation.selected.filter((id) =>
        eligible.has(id)
      )
      if (invitationIds.length === 0) return $
      return $.evolve({
        bulkCancellation: {
          ...bulkCancellation,
          outcome: null,
          phase: BulkInvitationPhase.Pending({ invitationIds })
        }
      }).run(
        CancelSelectedInvitations.make({
          organizationId: $.props.organizationId,
          invitationIds
        }).pipe(
          Command.map((receipts) =>
            Message.SettledBulkCancellation({ receipts })
          )
        )
      )
    },

    SettledBulkCancellation: ($, { receipts }) => {
      const { bulkCancellation, cancellation } = $.model
      if (!BulkInvitationPhase.is("Pending")(bulkCancellation.phase)) return $
      const { organizationId } = $.props
      const targets = new Set(bulkCancellation.phase.invitationIds)
      const confirmed = new Map<
        string,
        typeof InvitationCancellationReceipt.Type
      >()
      for (const receipt of receipts) {
        if (
          receipt.organizationId === organizationId &&
          targets.has(receipt.invitationId)
        ) {
          confirmed.set(receipt.invitationId, receipt)
        }
      }
      const next = Array.reduce(
        [...confirmed.values()],
        cancellation,
        (state, receipt) => recordCancellation(state, organizationId, receipt)
      )
      const settled = $.evolve({
        cancellation: next,
        bulkCancellation: {
          ...emptyBulkInvitationSelection,
          outcome: {
            canceled: confirmed.size,
            unconfirmed: targets.size - confirmed.size
          }
        }
      }).run(
        HtmlCommand.focus(bulkFeedbackRef, () =>
          Message.FocusedCancellationFeedback()
        )
      )
      return next === cancellation
        ? settled
        : settled.run(refreshCanceledInvitations(organizationId, next.revision))
    },

    Searched: ($, { query }) =>
      $.evolve({ query: () => query, localOffset: 0 }),

    FilteredRole: ($, { role }) => {
      const { paging } = $.model
      if (paging === null)
        return $.evolve({ role: () => role, localOffset: 0, openFilter: null })
      if (role !== "" && !isStaticRole(role)) return $
      const selectedRole = role === "" ? undefined : role
      const { limit, sortDirection } = paging.request
      if (paging.request.role === selectedRole)
        return $.evolve({ openFilter: null })
      const pending = nextMemberRead(
        {
          limit,
          offset: 0,
          ...(selectedRole !== undefined && { role: selectedRole }),
          ...(sortDirection !== undefined && { sortDirection })
        },
        paging.revision
      )
      return $.evolve({ paging: () => pending, openFilter: null }).run(
        readMemberPage($.props.organizationId, pending)
      )
    },

    FilteredStatus: ($, { status }) =>
      $.evolve({ status: () => status, localOffset: 0, openFilter: null }),

    SortedColumn: ($, { column, shift }) => {
      const { paging } = $.model
      if (paging === null)
        return $.evolve({
          localOffset: 0,
          sorting: () => nextPeopleSort($.model.sorting, column, shift)
        })
      if (column !== "role") return $
      const { sortDirection, ...request } = paging.request
      const direction = nextPeopleSort(
        serverSorting(sortDirection),
        column,
        false
      )[0]?.direction
      const pending = nextMemberRead(
        {
          ...request,
          offset: 0,
          ...(direction !== undefined && { sortDirection: direction })
        },
        paging.revision
      )
      return $.evolve({ paging: () => pending }).run(
        readMemberPage($.props.organizationId, pending)
      )
    }
  },
  view: (h, filters) => {
    const { kind, organizationId, className } = h.props
    const { paging } = filters
    const state =
      paging === null ? (h.props.state ?? filters.state) : filters.state
    const pending =
      paging !== null && MemberPagePhase.is("Pending")(paging.phase)
    const pageFailure =
      paging !== null &&
      MemberPagePhase.is("Failed")(paging.phase) &&
      paging.phase.message
    const failure =
      paging === null
        ? h.props.state === undefined &&
          PeopleState.is("Failed")(state) &&
          state.message
        : pageFailure
    const people =
      PeopleState.is("Ready")(state) && Redacted.value(state.snapshot)
    const { cancellation, memberAnnouncementRevision, lastMemberChange } =
      filters
    const bulkMemberResult = filters.bulkMemberSelection.outcome
    const snapshot =
      people &&
      (kind === "invitations"
        ? applyCancellationRefresh(people, cancellation)
        : applyMemberChanges(people, filters))
    const loaded = snapshot && snapshot.organizationId === organizationId
    const announced = filters.singleCancellations > 0
    const { outcome } = filters.bulkCancellation
    return h.section
      .attrs({
        "aria-labelledby": h.id("title"),
        "aria-busy": pending ? "true" : undefined
      })
      .class("flex min-w-0 flex-col gap-3", className)
      .children(
        h.div
          .class("flex items-end justify-between gap-3")
          .children(
            h.h2
              .id(h.id("title"))
              .class("truncate text-sm font-semibold")
              .children(heading[kind]),
            loaded &&
              !(kind === "invitations" && h.props.inviteInEmptyState) &&
              inviteAction(h, snapshot)
          ),
        kind === "members" &&
          h.p
            .ref(memberChangeFeedbackRef)
            .attrs({ role: "status", tabindex: "-1" })
            .class(lastMemberChange === null ? "sr-only" : "text-sm")
            .children(
              lastMemberChange !== null &&
                h.span
                  .key(String(memberAnnouncementRevision))
                  .children(
                    memberChangeCopy(lastMemberChange, bulkMemberResult)
                  )
            ),
        kind === "members" &&
          filters.memberRefreshFailed &&
          h.p
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children("Could not refresh members."),
        filters.createdFromEmpty &&
          h.p
            .attr("role", "status")
            .class("text-sm text-muted-foreground")
            .children("Invitation created"),
        kind === "invitations" &&
          h.p
            .ref(cancellationFeedbackRef)
            .attrs({ role: "status", tabindex: "-1" })
            .class(announced ? "text-sm" : "sr-only")
            .children(
              announced &&
                h.span
                  .key(String(filters.singleCancellations))
                  .children(cancellationCopy.confirmed)
            ),
        kind === "invitations" &&
          h.props.canCancelInvitation === true &&
          h.p
            .ref(bulkFeedbackRef)
            .attrs({ role: "status", tabindex: "-1" })
            .class(outcome === null ? "sr-only" : "text-sm")
            .children(outcome === null ? "" : bulkInvitationOutcome(outcome)),
        kind === "invitations" &&
          cancellation.failed &&
          h.p
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children(cancellationCopy.refreshFailed),
        loaded && loadedTable(h, { snapshot, filters, kind }),
        !loaded && pending && kind === "members" && loadingMembersTable(h),
        !loaded &&
          paging === null &&
          PeopleState.is("Loading")(state) &&
          h.div
            .attr("aria-busy", "true")
            .class("grid gap-3 rounded-xl border p-4")
            .children(
              h.span.class("sr-only").children(`Loading ${kind}…`),
              h.div.class("h-4 w-2/3 animate-pulse rounded-sm bg-muted"),
              h.div.class("h-4 w-1/2 animate-pulse rounded-sm bg-muted")
            ),
        failure &&
          h.div.class("flex items-center gap-2").children(
            h.p
              .attr("role", "alert")
              .class("text-sm text-destructive")
              .children(failure),
            h.button
              .attr("type", "button")
              .class(buttonVariants({ variant: "outline", size: "sm" }))
              .on("click", Message.RetriedRead())
              .children("Try again")
          )
      )
  }
})
