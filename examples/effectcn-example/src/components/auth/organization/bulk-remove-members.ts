import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  bulkInvitationIcon,
  emptyBulkInvitationSelection,
  selectBulkRows
} from "./bulk-cancel-invitations"
import {
  BulkMemberRemovalResult,
  type MemberRemovalReceipt
} from "./member-removal-commands"

export const bulkMemberCopy = {
  action: "Remove selected members",
  description:
    "Remove the selected members from this organization? They will lose access immediately."
}
export const BulkMemberPhase = UiSchema.TaggedEnum({
  Selecting: {},
  Confirming: {},
  Pending: { memberIds: Schema.Array(Schema.String) }
})
export const BulkMemberSelection = Schema.Struct({
  selected: Schema.Array(Schema.String),
  anchor: Schema.NullOr(Schema.String),
  phase: BulkMemberPhase,
  uncertain: Schema.Array(Schema.String),
  outcome: Schema.NullOr(
    Schema.Struct({
      removed: Schema.Int,
      denied: Schema.Int,
      unconfirmed: Schema.Int
    })
  )
})
export const emptyBulkMemberSelection: typeof BulkMemberSelection.Type = {
  selected: [],
  anchor: null,
  phase: BulkMemberPhase.Selecting(),
  uncertain: [],
  outcome: null
}

export function selectMemberRows(
  state: typeof BulkMemberSelection.Type,
  change: Parameters<typeof selectBulkRows>[1]
): typeof BulkMemberSelection.Type {
  if (!BulkMemberPhase.is("Selecting")(state.phase)) return state
  const { selected, anchor } = selectBulkRows(
    {
      ...emptyBulkInvitationSelection,
      selected: state.selected,
      anchor: state.anchor
    },
    change
  )
  return { ...state, selected, anchor }
}

export function settleMemberRemovals(
  state: typeof BulkMemberSelection.Type,
  organizationId: string,
  results: readonly (typeof BulkMemberRemovalResult.Type)[]
) {
  if (!BulkMemberPhase.is("Pending")(state.phase)) return undefined
  const targets = new Set(state.phase.memberIds)
  const receipts: (typeof MemberRemovalReceipt.Type)[] = []
  const unconfirmed: string[] = []
  let denied = 0
  for (const id of targets) {
    const matches = results.filter((result) =>
      BulkMemberRemovalResult.is("Removed")(result)
        ? result.receipt.memberId === id
        : result.memberId === id
    )
    const [match] = matches
    if (matches.length !== 1 || match === undefined) {
      unconfirmed.push(id)
    } else if (
      BulkMemberRemovalResult.is("Removed")(match) &&
      match.receipt.organizationId === organizationId
    ) {
      receipts.push(match.receipt)
    } else if (BulkMemberRemovalResult.is("Denied")(match)) {
      denied += 1
    } else {
      unconfirmed.push(id)
    }
  }
  return {
    receipts,
    selection: {
      selected: state.selected.filter((id) => !targets.has(id)),
      anchor:
        state.anchor !== null && targets.has(state.anchor)
          ? null
          : state.anchor,
      phase: BulkMemberPhase.Selecting(),
      uncertain: [...new Set([...state.uncertain, ...unconfirmed])],
      outcome: {
        removed: receipts.length,
        denied,
        unconfirmed: unconfirmed.length
      }
    }
  }
}

export const bulkMemberOutcome = ({
  removed,
  denied,
  unconfirmed
}: NonNullable<typeof BulkMemberSelection.Type.outcome>) => {
  const confirmed = `${removed} ${removed === 1 ? "member" : "members"} removed.`
  const refusals =
    denied === 0
      ? ""
      : ` ${denied} ${denied === 1 ? "removal denied" : "removals denied"}.`
  const unknown =
    unconfirmed === 0
      ? ""
      : ` ${unconfirmed} ${unconfirmed === 1 ? "removal unconfirmed" : "removals unconfirmed"}.`
  return confirmed + refusals + unknown
}

export const BulkMemberDialogEvent = UiSchema.TaggedEnum({
  DismissedBulkRemoval: {},
  ConfirmedBulkRemoval: {}
})
export const BulkRemoveMembers = Html.component({
  name: "BulkRemoveMembers",
  props: Schema.Struct({ count: Schema.Int, pending: Schema.Boolean }),
  model: Schema.Null,
  message: BulkMemberDialogEvent,
  events: BulkMemberDialogEvent,
  restore: false
}).make({
  init: () => null,
  update: ($, message) => ($.props.pending ? $ : $.emit(message)),
  view: (h) => {
    const { count, pending } = h.props
    return h.dialog
      .modal(true)
      .class(
        "fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-2rem)] max-w-xs sm:max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10"
      )
      .attrs({
        role: "alertdialog",
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .on("cancel", BulkMemberDialogEvent.DismissedBulkRemoval(), {
        preventDefault: "always"
      })
      .children(
        h.div.class("flex flex-col gap-4").children(
          h.div
            .class(
              "grid justify-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:justify-items-start sm:gap-x-4 sm:text-start"
            )
            .children(
              h.span
                .class(
                  "mb-2 grid size-10 place-items-center rounded-md bg-muted sm:row-span-2 [&_svg]:size-6"
                )
                .children(bulkInvitationIcon(h)),
              h.h2
                .id(h.id("title"))
                .class("text-base font-medium sm:col-start-2")
                .children(bulkMemberCopy.action),
              h.p
                .id(h.id("description"))
                .class("text-muted-foreground sm:col-start-2")
                .children(bulkMemberCopy.description),
              pending &&
                h.p
                  .attr("role", "status")
                  .children(
                    `Removing ${count} ${count === 1 ? "member" : "members"}…`
                  )
            ),
          h.div
            .class(
              "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
            )
            .children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline", class: "h-8" }))
                .disabled(pending)
                .on("click", BulkMemberDialogEvent.DismissedBulkRemoval())
                .children("Cancel"),
              h.button
                .attrs({
                  type: "button",
                  "aria-disabled": pending || count === 0 ? "true" : undefined,
                  "data-loading": pending ? "" : undefined
                })
                .class(
                  buttonVariants({
                    variant: "destructive",
                    class: "h-8 aria-disabled:opacity-50"
                  })
                )
                .on("click", BulkMemberDialogEvent.ConfirmedBulkRemoval())
                .children(bulkMemberCopy.action)
            )
        )
      )
  }
})
