import { Schema } from "effect"
import { Html } from "effect/ui/html"
import {
  MemberRosterEvent,
  OrganizationRoster,
  rosterProps
} from "./people-roster"
import { memberPagingProps, memberRosterKey } from "./people-state"

const props = Schema.Struct({ ...rosterProps, ...memberPagingProps })
export type OrganizationMembersProps = typeof props.Type

export const OrganizationMembers = Html.component({
  name: "OrganizationMembers",
  props,
  model: Schema.Null,
  message: MemberRosterEvent,
  events: MemberRosterEvent
}).make({
  init: () => null,
  update: {
    InvitationCreated: ($, event) => $.emit(event),
    Completed: ($, event) =>
      event.organizationId === $.props.organizationId ? $.emit(event) : $
  },
  view: (h) =>
    OrganizationRoster(h, {
      key: memberRosterKey(h.props),
      props: { ...h.props, kind: "members" },
      onEmit: {
        Completed: MemberRosterEvent.Completed,
        InvitationCreated: MemberRosterEvent.InvitationCreated,
        ObservedPagedPeople: () => undefined
      }
    })
})
