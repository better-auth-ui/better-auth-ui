import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { RemoveTeam, TeamRemovalResult } from "./team-removal-commands"

const Feedback = Schema.Literals([
  "denied",
  "active",
  "last",
  "unavailable",
  "unconfirmed"
])
const Phase = UiSchema.TaggedEnum({
  Confirming: {},
  Pending: {},
  Blocked: { reason: Feedback }
})
const Message = UiSchema.TaggedEnum({
  Dismissed: {},
  Submitted: {},
  Settled: { result: TeamRemovalResult }
})
const Event = UiSchema.TaggedEnum({
  Closed: { removed: Schema.Boolean },
  RequestedCatalogue: {}
})

const Dialog = Html.component({
  name: "TeamRemovalDialog",
  props: Schema.Struct({
    organizationId: Schema.String,
    teamId: Schema.String,
    teamName: Schema.Redacted(Schema.String),
    allowed: Schema.Boolean
  }),
  model: Phase,
  message: Message,
  events: Event,
  restore: false
})

const copy = {
  denied: "You do not have permission to delete this team.",
  active: "You cannot delete the active team.",
  last: "The last team in this organization cannot be deleted.",
  unavailable: "Could not delete the team.",
  unconfirmed:
    "Could not confirm deletion. Check the team list before trying again."
}

export const TeamRemovalDialog = Dialog.make({
  init: () => Phase.Confirming(),
  update: {
    Dismissed: ($) =>
      Phase.is("Pending")($.model)
        ? $
        : $.emit(Event.Closed({ removed: false })),
    Submitted: ($) => {
      if (!Phase.is("Confirming")($.model) || !$.props.allowed) return $
      const { organizationId, teamId } = $.props
      return $.set(Phase.Pending()).run(
        RemoveTeam.make({ organizationId, teamId }).pipe(
          Command.map((result) => Message.Settled({ result }))
        )
      )
    },
    Settled: ($, { result }) => {
      if (!Phase.is("Pending")($.model)) return $
      const uncertain = () =>
        $.set(Phase.Blocked({ reason: "unconfirmed" })).emit(
          Event.RequestedCatalogue()
        )
      return TeamRemovalResult.match(result, {
        Removed: ({ receipt }) =>
          receipt.organizationId === $.props.organizationId &&
          receipt.teamId === $.props.teamId
            ? $.emit(Event.Closed({ removed: true }))
            : uncertain(),
        Denied: () =>
          $.set(Phase.Blocked({ reason: "denied" })).emit(
            Event.RequestedCatalogue()
          ),
        ActiveTeam: () => $.set(Phase.Blocked({ reason: "active" })),
        LastTeam: () => $.set(Phase.Blocked({ reason: "last" })),
        Unavailable: () => $.set(Phase.Blocked({ reason: "unavailable" })),
        Unconfirmed: uncertain
      })
    }
  },
  view: (h, phase) => {
    const pending = Phase.is("Pending")(phase)
    return h.dialog
      .modal(true)
      .attrs({
        role: "alertdialog",
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Dismissed(), { preventDefault: "always" })
      .children(
        h.form
          .class("flex min-w-0 flex-col gap-4")
          .attrs({
            "aria-labelledby": h.id("title"),
            "aria-busy": pending ? "true" : undefined
          })
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.div.class("flex flex-col gap-1").children(
              h.h2
                .id(h.id("title"))
                .class("text-base font-medium")
                .children("Delete team"),
              h.p
                .id(h.id("description"))
                .class("text-sm text-muted-foreground wrap-anywhere")
                .children(
                  "Delete ",
                  h.strong
                    .class("font-medium text-foreground")
                    .children(Redacted.value(h.props.teamName)),
                  " and its team memberships? This cannot be undone. Organization memberships and user accounts will remain."
                )
            ),
            Phase.is("Blocked")(phase) &&
              h.p
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(copy[phase.reason]),
            pending &&
              h.p
                .attr("role", "status")
                .class("sr-only")
                .children("Deleting team…"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants({ variant: "destructive" }))
                .disabled(!Phase.is("Confirming")(phase) || !h.props.allowed)
                .children("Delete team")
            )
          )
      )
  }
})
