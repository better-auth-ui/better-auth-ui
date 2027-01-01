import { Array, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { invitationRoleLabelsField } from "./invite-member-dialog"
import { OrganizationInvitations } from "./organization-invitations"
import { OrganizationMembers } from "./organization-members"
import { InvitationReceiptData } from "./people-commands"
import {
  OrganizationRoster,
  PeopleLeaveEvent,
  rosterProps
} from "./people-roster"
import {
  memberPagingProps,
  memberRosterKey,
  peopleMessages,
  PeopleState,
  peopleProps,
  peopleStateFrom,
  readPeople,
  recordInvitation
} from "./people-state"

const props = Schema.Struct({
  ...peopleProps,
  organizationName: rosterProps.organizationName,
  localization: rosterProps.localization,
  ...memberPagingProps,
  ...invitationRoleLabelsField
})
export type OrganizationPeopleProps = typeof props.Type

const PeopleMessage = UiSchema.TaggedEnum({
  ...peopleMessages,
  Completed: { organizationId: Schema.String, action: Schema.Literal("leave") },
  ObservedPagedPeople: { state: PeopleState }
})

const receiptId = (receipt: typeof InvitationReceiptData.Type) =>
  Redacted.value(receipt).invitation.id

const PeopleContent = Html.component({
  name: "OrganizationPeopleContent",
  props,
  model: Schema.Struct({
    state: PeopleState,
    receipts: Schema.Array(InvitationReceiptData)
  }),
  message: PeopleMessage,
  events: PeopleLeaveEvent,
  restore: false
}).make({
  init: ($) => {
    const initialized = $.set({ state: PeopleState.Loading(), receipts: [] })
    return $.props.pageSize === undefined
      ? initialized.run(readPeople($.props.organizationId))
      : initialized
  },
  update: {
    Completed: ($, event) =>
      event.organizationId === $.props.organizationId
        ? $.emit(PeopleLeaveEvent.Completed(event))
        : $,
    RetriedRead: ($) =>
      $.evolve({ state: PeopleState.Loading() }).run(
        readPeople($.props.organizationId)
      ),

    SettledRead: ($, { result }) =>
      $.evolve({
        state: () => peopleStateFrom(result, $.props.organizationId)
      }),

    ObservedPagedPeople: ($, { state }) => {
      if (!PeopleState.is("Ready")(state)) return $.set({ state, receipts: [] })
      const seen = new Set(
        Array.map(Redacted.value(state.snapshot).invitations, ({ id }) => id)
      )
      const receipts = Array.filter(
        $.model.receipts,
        (receipt) => !seen.has(receiptId(receipt))
      )
      // Receipts can be newer than the snapshot from an already-running GET.
      return $.set({
        state: Array.reduceRight(
          receipts,
          state as typeof PeopleState.Type,
          recordInvitation
        ),
        receipts
      })
    },

    CreatedInvitation: ($, { receipt }) => {
      const { state, receipts } = $.model
      if (
        Redacted.value(receipt).organizationId !== $.props.organizationId ||
        !PeopleState.is("Ready")(state)
      )
        return $
      return $.set({
        state: recordInvitation(state, receipt),
        receipts:
          $.props.pageSize === undefined
            ? receipts
            : [
                receipt,
                ...Array.filter(
                  receipts,
                  (previous) => receiptId(previous) !== receiptId(receipt)
                )
              ]
      })
    }
  },
  view: (h, { state }) => {
    const { organizationId, className, pageSize, roles, localization } = h.props
    const roster = {
      organizationId,
      ...(h.props.organizationName !== undefined && {
        organizationName: h.props.organizationName
      }),
      ...(roles !== undefined && { roles }),
      ...(localization !== undefined && { localization })
    }
    return h.div.class("flex flex-col gap-4 md:gap-6", className).children(
      pageSize === undefined &&
        PeopleState.is("Failed")(state) &&
        h.div.class("flex items-center gap-2").children(
          h.p
            .attr("role", "alert")
            .class("text-sm text-destructive")
            .children(state.message),
          h.button
            .attr("type", "button")
            .class(buttonVariants({ variant: "outline", size: "sm" }))
            .on("click", PeopleMessage.RetriedRead())
            .children("Try again")
        ),
      pageSize === undefined
        ? OrganizationMembers(h, {
            props: { ...roster, state },
            onEmit: {
              Completed: PeopleMessage.Completed,
              InvitationCreated: ({ receipt }) =>
                PeopleMessage.CreatedInvitation({ receipt })
            }
          })
        : OrganizationRoster(h, {
            props: { ...roster, pageSize, kind: "members" },
            onEmit: {
              Completed: PeopleMessage.Completed,
              InvitationCreated: ({ receipt }) =>
                PeopleMessage.CreatedInvitation({ receipt }),
              ObservedPagedPeople: ({ state: observed }) =>
                PeopleMessage.ObservedPagedPeople({ state: observed })
            }
          }),
      OrganizationInvitations(h, {
        props: { ...roster, state, inviteInEmptyState: true },
        onEmit: {
          InvitationCreated: ({ receipt }) =>
            PeopleMessage.CreatedInvitation({ receipt })
        }
      })
    )
  }
})

export const OrganizationPeople = Html.component({
  name: "OrganizationPeople",
  props,
  model: Schema.Null,
  message: PeopleLeaveEvent,
  events: PeopleLeaveEvent
}).make({
  init: () => null,
  update: {
    Completed: ($, event) =>
      event.organizationId === $.props.organizationId ? $.emit(event) : $
  },
  view: (h) =>
    PeopleContent(h, {
      key: memberRosterKey(h.props),
      props: h.props,
      onEmit: { Completed: PeopleLeaveEvent.Completed }
    })
})
