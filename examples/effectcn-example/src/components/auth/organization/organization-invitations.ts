import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  CancellationCapabilityResult,
  ReadInvitationCancellation
} from "./cancel-invitation-commands"
import { InviteMemberDialogEvent } from "./invite-member-dialog"
import { InvitationReceiptData } from "./people-commands"
import { OrganizationRoster, rosterProps } from "./people-roster"

const props = Schema.Struct(rosterProps)
export type OrganizationInvitationsProps = typeof props.Type

const Message = UiSchema.TaggedEnum({
  InvitationCreated: { receipt: InvitationReceiptData },
  SettledCancellationCapability: { result: CancellationCapabilityResult }
})

const InvitationsContent = Html.component({
  name: "OrganizationInvitationsContent",
  props,
  model: Schema.Boolean,
  message: Message,
  events: InviteMemberDialogEvent,
  restore: false
}).make({
  init: ($) =>
    $.set(false).run(
      ReadInvitationCancellation.make({
        organizationId: $.props.organizationId
      }).pipe(
        Command.map((result) =>
          Message.SettledCancellationCapability({ result })
        )
      )
    ),
  update: {
    InvitationCreated: ($, { receipt }) =>
      $.emit(InviteMemberDialogEvent.InvitationCreated({ receipt })),
    SettledCancellationCapability: ($, { result }) =>
      $.set(
        CancellationCapabilityResult.is("Loaded")(result) &&
          result.capability.organizationId === $.props.organizationId &&
          result.capability.canCancel
      )
  },
  view: (h, canCancelInvitation) =>
    OrganizationRoster(h, {
      props: { ...h.props, kind: "invitations", canCancelInvitation },
      onEmit: {
        InvitationCreated: ({ receipt }) =>
          Message.InvitationCreated({ receipt }),
        ObservedPagedPeople: () => undefined,
        Completed: () => undefined
      }
    })
})

export const OrganizationInvitations = Html.component({
  name: "OrganizationInvitations",
  props,
  model: Schema.Null,
  message: InviteMemberDialogEvent,
  events: InviteMemberDialogEvent
}).make({
  init: () => null,
  update: {
    InvitationCreated: ($, { receipt }) =>
      $.emit(InviteMemberDialogEvent.InvitationCreated({ receipt }))
  },
  view: (h) =>
    InvitationsContent(h, {
      key: h.props.organizationId,
      props: h.props,
      onEmit: {
        InvitationCreated: ({ receipt }) =>
          InviteMemberDialogEvent.InvitationCreated({ receipt })
      }
    })
})
