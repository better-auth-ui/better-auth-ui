import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  matchesTeamMemberRemoval,
  RemoveTeamMember,
  TeamMemberRemoveResult
} from "./team-member-remove-commands"
import {
  ReadTeamRoster,
  TeamRoster,
  TeamRosterResult,
  TeamRosterScope
} from "./team-roster-commands"

const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Loading: {},
  Ready: { roster: Schema.Redacted(TeamRoster) },
  Denied: {},
  Unavailable: {},
  RemovalDenied: {}
})
const Removal = UiSchema.TaggedEnum({
  Idle: {},
  Confirming: { id: Schema.String },
  Pending: { id: Schema.String }
})
const Model = Schema.Struct({
  revision: Schema.Int,
  phase: Phase,
  removal: Removal,
  feedback: Schema.NullOr(Schema.Literals(["removed", "unconfirmed"])),
  removalDenied: Schema.Boolean
})
const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  RequestedRefresh: {},
  SettledRead: { revision: Schema.Int, result: TeamRosterResult },
  RequestedRemoval: { id: Schema.String },
  CancelledRemoval: {},
  ConfirmedRemoval: {},
  SettledRemoval: { result: TeamMemberRemoveResult },
  RestoredFocus: {}
})

const Roster = Html.component({
  name: "TeamRosterAction",
  props: Schema.Struct({
    ...TeamRosterScope.fields,
    teamName: Schema.NonEmptyString,
    canRemoveTeamMember: Schema.Boolean
  }),
  model: Model,
  message: Message,
  restore: false
})

const trigger = Html.ref("TeamRosterTrigger", "button")
const restoreFocus = HtmlCommand.focus(trigger, () => Message.RestoredFocus())
const closeControl = Html.ref("TeamRosterClose", "button")
const focusClose = HtmlCommand.focus(closeControl, () =>
  Message.RestoredFocus()
)
const rowAction = (id: string) => Html.ref(`TeamRosterRemove:${id}`, "button")

const selectedMember = (phase: typeof Phase.Type, id: string) =>
  Phase.is("Ready")(phase)
    ? Redacted.value(phase.roster).members.find((member) => member.id === id)
    : undefined
const actionClass = buttonVariants({ size: "sm", variant: "outline" })

const read = (scope: typeof TeamRosterScope.Type, revision: number) =>
  ReadTeamRoster.make(scope).pipe(
    Command.map((result) => Message.SettledRead({ revision, result }))
  )

const rosterBody = Roster.fragment(
  (h, phase: typeof Phase.Type, canRemove: boolean) =>
    Phase.match(phase, {
      Closed: () => null,
      Loading: () =>
        h.p
          .attr("role", "status")
          .class("text-sm text-muted-foreground")
          .children("Loading team members…"),
      Denied: () =>
        h.p
          .attr("role", "alert")
          .class("text-sm")
          .children("You do not have access to this team’s members."),
      Unavailable: () =>
        h.p
          .attr("role", "alert")
          .class("text-sm")
          .children("Could not load team members."),
      RemovalDenied: () =>
        h.p
          .attr("role", "alert")
          .class("text-sm")
          .children("You do not have access to remove this team member."),
      Ready: ({ roster }) => {
        const { members } = Redacted.value(roster)
        if (members.length === 0) {
          return h.p
            .attr("role", "status")
            .class("text-sm text-muted-foreground")
            .children("No team members yet.")
        }
        return h.ul
          .attr("aria-label", "Team members")
          .class("flex min-w-0 flex-col gap-2")
          .children(
            members.map(({ id, label }) =>
              h.li
                .key(id)
                .class(
                  "flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                )
                .children(
                  h.span.class("min-w-0 wrap-anywhere").children(label),
                  canRemove &&
                    h.button
                      .ref(rowAction(id))
                      .attrs({
                        type: "button",
                        "aria-label": `Remove ${label}`,
                        "aria-haspopup": "dialog"
                      })
                      .class(
                        actionClass,
                        "text-destructive hover:text-destructive"
                      )
                      .on("click", Message.RequestedRemoval({ id }))
                      .children("Remove")
                )
            )
          )
      }
    })
)

const rosterDialog = Roster.fragment(
  (h, { phase, feedback, removalDenied }: typeof Model.Type) =>
    h.dialog
      .modal(true)
      .attrs({
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .class(
        "fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Closed(), { preventDefault: "always" })
      .children(
        h.div.class("flex min-w-0 flex-col gap-4").children(
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.h2
                .id(h.id("title"))
                .class("text-base font-medium wrap-anywhere")
                .children(`Team members: ${h.props.teamName}`),
              h.p
                .id(h.id("description"))
                .class("text-sm text-muted-foreground")
                .children("Members assigned to this team.")
            ),
          feedback === "removed" &&
            h.p
              .attr("role", "status")
              .class("text-sm")
              .children("Member removed."),
          feedback === "unconfirmed" &&
            h.p
              .attr("role", "alert")
              .class("text-sm")
              .children(
                "Could not confirm removal. Check the refreshed roster before trying again."
              ),
          rosterBody(h, phase, h.props.canRemoveTeamMember && !removalDenied),
          h.div.class("flex flex-wrap justify-end gap-2").children(
            h.button
              .ref(closeControl)
              .attrs({ type: "button", autofocus: "" })
              .class(actionClass)
              .on("click", Message.Closed())
              .children("Close"),
            h.button
              .attrs({
                type: "button",
                "aria-disabled": Phase.is("Loading")(phase) ? "true" : undefined
              })
              .class(actionClass, "aria-disabled:opacity-50")
              .on("click", Message.RequestedRefresh())
              .children("Refresh team members")
          )
        )
      )
)

const removalConfirmation = Roster.fragment(
  (h, label: string, pending: boolean) =>
    h.dialog
      .modal(true)
      .attrs({
        role: "alertdialog",
        "aria-labelledby": h.id("remove-title"),
        "aria-describedby": h.id("remove-description")
      })
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.CancelledRemoval(), { preventDefault: "always" })
      .children(
        h.form
          .class("flex min-w-0 flex-col gap-4")
          .attrs({
            "aria-busy": pending ? "true" : undefined,
            "aria-labelledby": h.id("remove-title")
          })
          .on("submit", Message.ConfirmedRemoval(), {
            preventDefault: "always"
          })
          .children(
            h.h2
              .id(h.id("remove-title"))
              .class("text-base font-medium")
              .children("Remove team member"),
            h.p
              .id(h.id("remove-description"))
              .class("text-sm text-muted-foreground wrap-anywhere")
              .children(
                "Remove ",
                h.strong.class("text-foreground").children(label),
                " from ",
                h.strong.class("text-foreground").children(h.props.teamName),
                "? Their organization membership and account will remain."
              ),
            pending &&
              h.p
                .attr("role", "status")
                .class("sr-only")
                .children("Removing team member…"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.CancelledRemoval())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants({ variant: "destructive" }))
                .disabled(pending || !h.props.canRemoveTeamMember)
                .children("Remove member")
            )
          )
      )
)

export const TeamRosterAction = Roster.make({
  init: () => ({
    revision: 0,
    phase: Phase.Closed(),
    removal: Removal.Idle(),
    feedback: null,
    removalDenied: false
  }),
  update: {
    Opened: ($) => {
      if (!Phase.is("Closed")($.model.phase)) return $
      const revision = $.model.revision + 1
      const { organizationId, teamId } = $.props
      return $.evolve({ revision, phase: Phase.Loading(), feedback: null }).run(
        read({ organizationId, teamId }, revision)
      )
    },
    Closed: ($) =>
      Phase.is("Closed")($.model.phase) || !Removal.is("Idle")($.model.removal)
        ? $
        : $.evolve({ phase: Phase.Closed(), feedback: null }).run(
            Command.interrupt(ReadTeamRoster),
            restoreFocus
          ),
    RequestedRefresh: ($) => {
      if (
        Phase.is("Closed")($.model.phase) ||
        Phase.is("Loading")($.model.phase) ||
        !Removal.is("Idle")($.model.removal)
      )
        return $
      const revision = $.model.revision + 1
      const { organizationId, teamId } = $.props
      return $.evolve({ revision, phase: Phase.Loading(), feedback: null }).run(
        read({ organizationId, teamId }, revision)
      )
    },
    SettledRead: ($, { revision, result }) => {
      if (revision !== $.model.revision || !Phase.is("Loading")($.model.phase))
        return $
      return $.evolve({
        phase: TeamRosterResult.match(result, {
          Denied: () => Phase.Denied(),
          Unavailable: () => Phase.Unavailable(),
          Loaded: ({ roster }) => {
            const { organizationId, teamId } = Redacted.value(roster)
            return organizationId === $.props.organizationId &&
              teamId === $.props.teamId
              ? Phase.Ready({ roster })
              : Phase.Unavailable()
          }
        })
      })
    },
    RequestedRemoval: ($, { id }) => {
      const { phase, removal, removalDenied } = $.model
      if (
        !$.props.canRemoveTeamMember ||
        removalDenied ||
        !Removal.is("Idle")(removal) ||
        !selectedMember(phase, id)
      )
        return $
      return $.evolve({ removal: Removal.Confirming({ id }), feedback: null })
    },
    CancelledRemoval: ($) => {
      const { removal } = $.model
      if (!Removal.is("Confirming")(removal)) return $
      return $.evolve({ removal: Removal.Idle() }).run(
        HtmlCommand.focus(rowAction(removal.id), () => Message.RestoredFocus())
      )
    },
    ConfirmedRemoval: ($) => {
      const { phase, removal, removalDenied } = $.model
      if (
        !$.props.canRemoveTeamMember ||
        removalDenied ||
        !Removal.is("Confirming")(removal) ||
        !selectedMember(phase, removal.id)
      )
        return $
      const { organizationId, teamId } = $.props
      return $.evolve({ removal: Removal.Pending({ id: removal.id }) }).run(
        RemoveTeamMember.make({
          organizationId,
          teamId,
          teamMemberId: removal.id
        }).pipe(Command.map((result) => Message.SettledRemoval({ result })))
      )
    },
    SettledRemoval: ($, { result }) => {
      const { removal } = $.model
      if (!Removal.is("Pending")(removal)) return $
      if (TeamMemberRemoveResult.is("Denied")(result)) {
        return $.evolve({
          phase: Phase.RemovalDenied(),
          removal: Removal.Idle(),
          removalDenied: true
        }).run(focusClose)
      }
      const { organizationId, teamId } = $.props
      const confirmed =
        TeamMemberRemoveResult.is("Removed")(result) &&
        matchesTeamMemberRemoval(Redacted.value(result.receipt), {
          organizationId,
          teamId,
          teamMemberId: removal.id
        })
      const revision = $.model.revision + 1
      return $.evolve({
        revision,
        phase: Phase.Loading(),
        removal: Removal.Idle(),
        feedback: confirmed ? "removed" : "unconfirmed"
      }).run(read({ organizationId, teamId }, revision), focusClose)
    },
    RestoredFocus: ($) => $
  },
  view: (h, model) => {
    const { phase, removal } = model
    const selected =
      !Removal.is("Idle")(removal) && selectedMember(phase, removal.id)
    return h.div.class("shrink-0").children(
      h.button
        .ref(trigger)
        .attrs({
          type: "button",
          "aria-label": `View members of ${h.props.teamName}`,
          "aria-haspopup": "dialog"
        })
        .class(actionClass)
        .on("click", Message.Opened())
        .children("View members"),
      !Phase.is("Closed")(phase) && rosterDialog(h, model),
      selected &&
        removalConfirmation(h, selected.label, Removal.is("Pending")(removal))
    )
  }
})
