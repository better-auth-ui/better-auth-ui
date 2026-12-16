import { Array, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  CancellationResult,
  CancelOrganizationInvitation,
  InvitationCancellationReceipt
} from "./cancel-invitation-commands"
import {
  PeopleResult,
  PeopleSnapshot,
  ReadOrganizationPeople,
  type OrganizationPeopleSnapshot
} from "./people-commands"

export const cancellationCopy = {
  action: "Cancel invitation",
  pending: "Canceling invitation…",
  confirmed: "Invitation canceled.",
  refreshFailed: "Could not refresh invitations."
}

export const CancellationEvent = UiSchema.TaggedEnum({
  CanceledInvitation: {
    receipt: InvitationCancellationReceipt,
    restoreFocus: Schema.Boolean
  }
})

const failureCopy = CancellationResult.match({
  Confirmed: () => "Could not cancel invitation.",
  SignedOut: () => "Sign in again to cancel this invitation.",
  Forbidden: () => "You do not have permission to cancel this invitation.",
  NotFound: () => "This invitation is no longer available.",
  NoLongerPending: () => "This invitation is no longer pending.",
  InvalidInput: () => "Could not cancel invitation.",
  Unavailable: () => "Could not cancel invitation."
})

const Phase = UiSchema.TaggedEnum({
  Ready: {},
  Pending: {},
  Failed: { message: Schema.String },
  Confirmed: {}
})
const Message = UiSchema.TaggedEnum({
  RequestedCancellation: {},
  FocusedCancellation: {},
  BlurredCancellation: {},
  SettledCancellation: { result: CancellationResult }
})

const Def = Html.component({
  name: "CancelInvitation",
  props: Schema.Struct({
    organizationId: Schema.String,
    invitationId: Schema.String
  }),
  model: Schema.Struct({ phase: Phase, focused: Schema.Boolean }),
  message: Message,
  events: CancellationEvent,
  restore: false
})

export const CancelInvitation = Def.make({
  init: () => ({ phase: Phase.Ready(), focused: false }),
  update: {
    FocusedCancellation: ($) => $.evolve({ focused: true }),
    BlurredCancellation: ($) => $.evolve({ focused: false }),
    RequestedCancellation: ($) => {
      if (
        !Phase.is("Ready")($.model.phase) &&
        !Phase.is("Failed")($.model.phase)
      ) {
        return $
      }
      return $.evolve({ phase: Phase.Pending() }).run(
        CancelOrganizationInvitation.make($.props).pipe(
          Command.map((result) => Message.SettledCancellation({ result }))
        )
      )
    },
    SettledCancellation: ($, { result }) => {
      if (!Phase.is("Pending")($.model.phase)) return $
      if (
        !CancellationResult.is("Confirmed")(result) ||
        result.receipt.organizationId !== $.props.organizationId ||
        result.receipt.invitationId !== $.props.invitationId
      ) {
        return $.evolve({
          phase: Phase.Failed({ message: failureCopy(result) })
        })
      }
      return $.evolve({ phase: Phase.Confirmed() }).emit(
        CancellationEvent.CanceledInvitation({
          receipt: result.receipt,
          restoreFocus: $.model.focused
        })
      )
    }
  },
  view: (h, { phase }) => {
    const pending = Phase.is("Pending")(phase)
    return h.div.class("flex flex-col items-end gap-1").children(
      !Phase.is("Confirmed")(phase) &&
        h.button
          .attrs({
            type: "button",
            title: cancellationCopy.action,
            "aria-label": cancellationCopy.action,
            "aria-disabled": pending ? "true" : undefined
          })
          .class(
            buttonVariants({
              size: "icon",
              variant: "outline",
              class:
                "size-8 rounded-lg [&_svg]:size-4 border-border shadow-none dark:border-input dark:bg-input/30 dark:hover:bg-input/50 text-destructive hover:bg-muted hover:text-foreground aria-disabled:opacity-50"
            })
          )
          .on("focus", Message.FocusedCancellation())
          .on("blur", Message.BlurredCancellation())
          .on("click", Message.RequestedCancellation())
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
              .class("size-4", pending && "motion-safe:animate-spin")
              .children(
                pending
                  ? h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56")
                  : [
                      h.path.attr("d", "M18 6 6 18"),
                      h.path.attr("d", "m6 6 12 12")
                    ]
              )
          ),
      h.span
        .attr("role", "status")
        .class("sr-only")
        .children(pending ? cancellationCopy.pending : ""),
      Phase.is("Failed")(phase) &&
        h.p
          .attr("role", "alert")
          .class("text-xs text-destructive")
          .children(phase.message)
    )
  }
})

export const CancellationRefresh = Schema.Struct({
  revision: Schema.Int,
  canceledIds: Schema.Array(Schema.String),
  refreshed: Schema.NullOr(PeopleSnapshot),
  failed: Schema.Boolean
})
export const emptyCancellationRefresh: typeof CancellationRefresh.Type = {
  revision: 0,
  canceledIds: [],
  refreshed: null,
  failed: false
}

export const cancellationRefreshMessage = {
  RefreshedCancellation: { revision: Schema.Int, result: PeopleResult }
}
const RefreshMessage = UiSchema.TaggedEnum(cancellationRefreshMessage)

export function recordCancellation(
  state: typeof CancellationRefresh.Type,
  organizationId: string,
  receipt: typeof InvitationCancellationReceipt.Type
): typeof CancellationRefresh.Type {
  if (
    receipt.organizationId !== organizationId ||
    state.canceledIds.includes(receipt.invitationId)
  ) {
    return state
  }
  return {
    ...state,
    revision: state.revision + 1,
    canceledIds: [...state.canceledIds, receipt.invitationId],
    failed: false
  }
}

export const refreshCanceledInvitations = (
  organizationId: string,
  revision: number
) =>
  ReadOrganizationPeople.make({ organizationId }).pipe(
    Command.map((result) =>
      RefreshMessage.RefreshedCancellation({ revision, result })
    )
  )

export function settleCancellationRefresh(
  state: typeof CancellationRefresh.Type,
  organizationId: string,
  { revision, result }: typeof RefreshMessage.Type
): typeof CancellationRefresh.Type {
  if (revision !== state.revision) return state
  if (
    !PeopleResult.is("Loaded")(result) ||
    Redacted.value(result.snapshot).organizationId !== organizationId
  ) {
    return { ...state, failed: true }
  }
  return { ...state, refreshed: result.snapshot, failed: false }
}

export function applyCancellationRefresh(
  snapshot: OrganizationPeopleSnapshot,
  state: typeof CancellationRefresh.Type
): OrganizationPeopleSnapshot {
  if (state.canceledIds.length === 0) return snapshot
  const refreshed =
    state.refreshed === null ? undefined : Redacted.value(state.refreshed)
  const confirmed = new Set(state.canceledIds)
  const source = refreshed?.invitations ?? snapshot.invitations
  const seen = new Set(Array.map(source, ({ id }) => id))
  // The shared People projection may already include a concurrent creation receipt.
  const added = Array.filter(snapshot.invitations, ({ id }) => !seen.has(id))
  const invitations = Array.map([...added, ...source], (invitation) =>
    confirmed.has(invitation.id)
      ? { ...invitation, status: "canceled" }
      : invitation
  )
  const limitReached = refreshed?.capacity?.invitationLimitReached
  return {
    ...snapshot,
    invitations,
    ...(limitReached !== undefined &&
      added.length === 0 && {
        capacity: { ...snapshot.capacity, invitationLimitReached: limitReached }
      })
  }
}
