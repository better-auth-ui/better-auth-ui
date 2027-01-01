import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import { submitTeamName } from "./team-create-commands"
import { RenameTeam, TeamRenameResult } from "./team-rename-commands"

const Draft = Schema.Redacted(Schema.String)
const Feedback = Schema.Literals([
  "required",
  "invalid",
  "denied",
  "unavailable"
])
const Phase = UiSchema.TaggedEnum({
  Editing: { draft: Draft, feedback: Schema.optionalKey(Feedback) },
  Pending: { draft: Draft },
  Unconfirmed: { draft: Draft }
})
const Message = UiSchema.TaggedEnum({
  EditedName: { value: Schema.String },
  Dismissed: {},
  Submitted: {},
  Settled: { result: TeamRenameResult }
})
const Event = UiSchema.TaggedEnum({
  Closed: { saved: Schema.Boolean },
  RequestedCatalogue: {}
})

const Dialog = Html.component({
  name: "TeamRenameDialog",
  props: Schema.Struct({
    organizationId: Schema.String,
    teamId: Schema.String,
    teamName: Draft,
    allowed: Schema.Boolean
  }),
  model: Phase,
  message: Message,
  events: Event,
  restore: false
})

const copy = {
  required: "Enter a team name.",
  invalid: "Enter a shorter team name.",
  denied: "You do not have permission to rename this team.",
  unavailable: "Could not rename the team. Try again.",
  unconfirmed:
    "Could not confirm rename. Check the team list before trying again."
}

const nameField = Dialog.fragment(
  (
    h,
    draft: string,
    pending: boolean,
    unconfirmed: boolean,
    invalid: boolean
  ) =>
    h.div.class("grid gap-2").children(
      h.label
        .attr("for", h.id("name"))
        .class("text-sm font-medium")
        .children("Name"),
      h.input
        .id(h.id("name"))
        .attrs({
          name: "name",
          type: "text",
          autofocus: "",
          required: "",
          readonly: unconfirmed ? "" : undefined,
          "aria-invalid": invalid ? "true" : undefined,
          "aria-describedby": invalid ? h.id("feedback") : undefined
        })
        .class(inputVariants())
        .value(draft)
        .disabled(pending)
        .on("input", ({ value }) => Message.EditedName({ value }))
    )
)

export const TeamRenameDialog = Dialog.make({
  init: ($) => Phase.Editing({ draft: $.props.teamName }),
  update: {
    EditedName: ($, { value }) =>
      Phase.is("Editing")($.model)
        ? $.set(Phase.Editing({ draft: Redacted.make(value) }))
        : $,
    Dismissed: ($) =>
      Phase.is("Pending")($.model) ? $ : $.emit(Event.Closed({ saved: false })),
    Submitted: ($) => {
      if (!Phase.is("Editing")($.model) || !$.props.allowed) return $
      const { draft } = $.model
      const { organizationId, teamId } = $.props
      const name = submitTeamName(Redacted.value(draft))
      if (name === undefined) {
        return $.set(
          Phase.Editing({
            draft,
            feedback: Redacted.value(draft).trim() ? "invalid" : "required"
          })
        )
      }
      return $.set(Phase.Pending({ draft })).run(
        RenameTeam.make({
          organizationId,
          teamId,
          name: Redacted.make(name)
        }).pipe(Command.map((result) => Message.Settled({ result })))
      )
    },
    Settled: ($, { result }) => {
      if (!Phase.is("Pending")($.model)) return $
      const { draft } = $.model
      const uncertain = () =>
        $.set(Phase.Unconfirmed({ draft })).emit(Event.RequestedCatalogue())
      return TeamRenameResult.match(result, {
        Renamed: ({ receipt }) => {
          const { organizationId, team } = Redacted.value(receipt)
          if (
            organizationId !== $.props.organizationId ||
            team.id !== $.props.teamId ||
            team.name !== submitTeamName(Redacted.value(draft))
          )
            return uncertain()
          return $.emit(Event.Closed({ saved: true }))
        },
        Invalid: () => $.set(Phase.Editing({ draft, feedback: "invalid" })),
        Denied: () =>
          $.set(Phase.Editing({ draft, feedback: "denied" })).emit(
            Event.RequestedCatalogue()
          ),
        Unavailable: () =>
          $.set(Phase.Editing({ draft, feedback: "unavailable" })),
        Unconfirmed: uncertain
      })
    }
  },
  view: (h, phase) => {
    const pending = Phase.is("Pending")(phase)
    const unconfirmed = Phase.is("Unconfirmed")(phase)
    const feedback = Phase.is("Editing")(phase) ? phase.feedback : undefined
    const error = unconfirmed ? copy.unconfirmed : feedback && copy[feedback]
    return h.dialog
      .modal(true)
      .attrs({
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Dismissed(), { preventDefault: "always" })
      .children(
        h.form
          .class("flex min-w-0 flex-col gap-6")
          .attrs({
            "aria-labelledby": h.id("title"),
            novalidate: "",
            "aria-busy": pending ? "true" : undefined
          })
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.div.class("flex flex-col gap-1").children(
              h.h2
                .id(h.id("title"))
                .class("text-base font-medium")
                .children("Rename team"),
              h.p
                .id(h.id("description"))
                .class("text-sm text-muted-foreground")
                .children(
                  `Change the name of ${Redacted.value(h.props.teamName)} in this organization.`
                )
            ),
            nameField(
              h,
              Redacted.value(phase.draft),
              pending,
              unconfirmed,
              feedback === "required" || feedback === "invalid"
            ),
            error &&
              h.p
                .id(h.id("feedback"))
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(error),
            pending &&
              h.p
                .attr("role", "status")
                .class("sr-only")
                .children("Renaming team…"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attr("type", "button")
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants())
                .disabled(pending || unconfirmed || !h.props.allowed)
                .children("Save changes")
            )
          )
      )
  }
})
