import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"

export const bulkInvitationCopy = {
  selectRow: "Select row",
  selectAll: "Select all rows on this page",
  action: "Cancel selected invitations",
  description: "Cancel the selected pending invitations?"
}

export const bulkInvitationIcon = <Msg>(h: Html.H<Msg>) =>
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
      h.path.attr(
        "d",
        "M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m-6 4v8m4-8v8"
      )
    )

export const BulkInvitationPhase = UiSchema.TaggedEnum({
  Selecting: {},
  Confirming: {},
  Pending: { invitationIds: Schema.Array(Schema.String) }
})
export const BulkInvitationSelection = Schema.Struct({
  selected: Schema.Array(Schema.String),
  anchor: Schema.NullOr(Schema.String),
  phase: BulkInvitationPhase,
  outcome: Schema.NullOr(
    Schema.Struct({ canceled: Schema.Int, unconfirmed: Schema.Int })
  )
})
export const emptyBulkInvitationSelection: typeof BulkInvitationSelection.Type =
  {
    selected: [],
    anchor: null,
    phase: BulkInvitationPhase.Selecting(),
    outcome: null
  }

export function selectBulkRows(
  state: typeof BulkInvitationSelection.Type,
  {
    eligible,
    visible,
    clicked,
    shift
  }: {
    readonly eligible: readonly string[]
    readonly visible: readonly string[]
    readonly clicked?: string
    readonly shift?: boolean
  }
): typeof BulkInvitationSelection.Type {
  if (!BulkInvitationPhase.is("Selecting")(state.phase)) return state
  const allowed = new Set(eligible)
  const selected = new Set(state.selected.filter((id) => allowed.has(id)))
  const visibleEligible = visible.filter((id) => allowed.has(id))
  if (visibleEligible.length === 0) return state

  if (clicked === undefined) {
    const remove = visibleEligible.every((id) => selected.has(id))
    for (const id of visibleEligible) {
      if (remove) selected.delete(id)
      else selected.add(id)
    }
    return { ...state, selected: [...selected] }
  }
  const end = visibleEligible.indexOf(clicked)
  if (end === -1) return state
  const start =
    state.anchor === null ? -1 : visibleEligible.indexOf(state.anchor)
  const changed =
    shift && start >= 0
      ? visibleEligible.slice(Math.min(start, end), Math.max(start, end) + 1)
      : [clicked]
  const remove = selected.has(clicked)
  for (const id of changed) {
    if (remove) selected.delete(id)
    else selected.add(id)
  }
  return { ...state, selected: [...selected], anchor: clicked }
}

export const bulkInvitationOutcome = ({
  canceled,
  unconfirmed
}: NonNullable<typeof BulkInvitationSelection.Type.outcome>) => {
  const confirmed = `${canceled} ${canceled === 1 ? "invitation" : "invitations"} canceled.`
  return unconfirmed === 0
    ? confirmed
    : `${confirmed} ${unconfirmed} ${unconfirmed === 1 ? "cancellation" : "cancellations"} not confirmed.`
}

export const BulkInvitationDialogEvent = UiSchema.TaggedEnum({
  DismissedBulkCancellation: {},
  ConfirmedBulkCancellation: {}
})

export const BulkInvitationDialog = Html.component({
  name: "BulkInvitationDialog",
  props: Schema.Struct({ count: Schema.Int, pending: Schema.Boolean }),
  model: Schema.Null,
  message: BulkInvitationDialogEvent,
  events: BulkInvitationDialogEvent,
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
      .on("cancel", BulkInvitationDialogEvent.DismissedBulkCancellation(), {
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
                .children(bulkInvitationCopy.action),
              h.p
                .id(h.id("description"))
                .class("text-muted-foreground sm:col-start-2")
                .children(bulkInvitationCopy.description),
              pending &&
                h.p
                  .attr("role", "status")
                  .children(
                    h.span.children(
                      `Canceling ${count} ${count === 1 ? "invitation" : "invitations"}…`
                    )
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
                .on(
                  "click",
                  BulkInvitationDialogEvent.DismissedBulkCancellation()
                )
                .children("Cancel"),
              h.button
                .attrs({
                  type: "button",
                  "aria-disabled": pending || count === 0 ? "true" : undefined
                })
                .attr("data-loading", pending ? "" : undefined)
                .class(
                  buttonVariants({
                    variant: "destructive",
                    class: "h-8 aria-disabled:opacity-50"
                  })
                )
                .on(
                  "click",
                  BulkInvitationDialogEvent.ConfirmedBulkCancellation()
                )
                .children(bulkInvitationCopy.action)
            )
        )
      )
  }
})
