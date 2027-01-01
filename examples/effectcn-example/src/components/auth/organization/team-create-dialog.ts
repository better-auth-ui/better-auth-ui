import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import {
  CreateTeam,
  submitTeamName,
  TeamCreateResult,
  validTeamScopeId
} from "./team-create-commands"

const Draft = Schema.Redacted(Schema.String)
const Feedback = Schema.Literals([
  "required",
  "invalid",
  "denied",
  "limit",
  "unavailable"
])
const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Editing: { draft: Draft, feedback: Schema.optionalKey(Feedback) },
  Pending: { draft: Draft },
  Unconfirmed: { draft: Draft }
})
const Message = UiSchema.TaggedEnum({
  Opened: {},
  Dismissed: {},
  EditedName: { value: Schema.String },
  Submitted: {},
  Settled: { result: TeamCreateResult },
  RestoredFocus: {}
})
export const TeamCreateEvent = UiSchema.TaggedEnum({
  Reconcile: { closed: Schema.Boolean },
  FocusFallback: {}
})

const Dialog = Html.component({
  name: "TeamCreateAction",
  props: Schema.Struct({
    organizationId: Schema.String,
    allowed: Schema.Boolean,
    atCapacity: Schema.Boolean
  }),
  model: Phase,
  message: Message,
  events: TeamCreateEvent,
  restore: false
})

const trigger = Html.ref("TeamCreateTrigger", "button")
const restoreFocus = HtmlCommand.focus(trigger, () => Message.RestoredFocus())
const copy = {
  required: "Enter a team name.",
  invalid: "Enter a shorter team name.",
  denied: "You do not have permission to create a team in this organization.",
  limit: "You have reached the team limit for this organization.",
  unavailable: "Could not create the team. Try again.",
  unconfirmed:
    "Could not confirm creation. Check the team list before trying again."
}

const TeamNameField = Dialog.fragment(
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

const createDialog = Dialog.fragment(
  (h, phase: Exclude<typeof Phase.Type, { readonly _tag: "Closed" }>) => {
    const pending = Phase.is("Pending")(phase)
    const unconfirmed = Phase.is("Unconfirmed")(phase)
    const feedback = Phase.is("Editing")(phase) ? phase.feedback : undefined
    const knownLimit = h.props.atCapacity ? copy.limit : undefined
    const error = unconfirmed
      ? copy.unconfirmed
      : ((feedback && copy[feedback]) ?? knownLimit)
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
            h.div
              .class("flex flex-col gap-1")
              .children(
                h.h2
                  .id(h.id("title"))
                  .class("text-base font-medium")
                  .children("Create team"),
                h.p
                  .id(h.id("description"))
                  .class("text-sm text-muted-foreground")
                  .children("Create a team in this organization.")
              ),
            TeamNameField(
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
                .children("Creating team…"),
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
                .disabled(
                  pending ||
                    unconfirmed ||
                    !h.props.allowed ||
                    h.props.atCapacity
                )
                .children("Create team")
            )
          )
      )
  }
)

export const TeamCreateAction = Dialog.make({
  init: () => Phase.Closed(),
  update: {
    Opened: ($) =>
      Phase.is("Closed")($.model) && $.props.allowed && !$.props.atCapacity
        ? $.set(Phase.Editing({ draft: Redacted.make("") }))
        : $,
    Dismissed: ($) => {
      if (Phase.is("Closed")($.model) || Phase.is("Pending")($.model)) return $
      const closed = $.set(Phase.Closed())
      return $.props.allowed && !$.props.atCapacity
        ? closed.run(restoreFocus)
        : closed.emit(TeamCreateEvent.FocusFallback())
    },
    EditedName: ($, { value }) =>
      Phase.is("Editing")($.model)
        ? $.set(Phase.Editing({ draft: Redacted.make(value) }))
        : $,
    Submitted: ($) => {
      if (
        !Phase.is("Editing")($.model) ||
        !$.props.allowed ||
        $.props.atCapacity
      )
        return $
      const { draft } = $.model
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
        CreateTeam.make({
          organizationId: $.props.organizationId,
          name: Redacted.make(name)
        }).pipe(Command.map((result) => Message.Settled({ result })))
      )
    },
    Settled: ($, { result }) => {
      if (!Phase.is("Pending")($.model)) return $
      const { draft } = $.model
      const uncertain = () =>
        $.set(Phase.Unconfirmed({ draft })).emit(
          TeamCreateEvent.Reconcile({ closed: false })
        )
      return TeamCreateResult.match(result, {
        Created: ({ receipt }) => {
          const { organizationId, team } = Redacted.value(receipt)
          if (
            organizationId !== $.props.organizationId ||
            team.name !== submitTeamName(Redacted.value(draft)) ||
            !validTeamScopeId(team.id)
          )
            return uncertain()
          return $.set(Phase.Closed()).emit(
            TeamCreateEvent.Reconcile({ closed: true })
          )
        },
        Invalid: () => $.set(Phase.Editing({ draft, feedback: "invalid" })),
        Denied: () =>
          $.set(Phase.Editing({ draft, feedback: "denied" })).emit(
            TeamCreateEvent.Reconcile({ closed: false })
          ),
        LimitReached: () =>
          $.set(Phase.Editing({ draft, feedback: "limit" })).emit(
            TeamCreateEvent.Reconcile({ closed: false })
          ),
        Unavailable: () =>
          $.set(Phase.Editing({ draft, feedback: "unavailable" })),
        Unconfirmed: uncertain
      })
    },
    RestoredFocus: ($) => $
  },
  view: (h, phase) =>
    h.div.class("contents").children(
      h.props.allowed &&
        h.button
          .ref(trigger)
          .attrs({
            type: "button",
            "aria-haspopup": "dialog",
            "aria-describedby":
              h.props.atCapacity && Phase.is("Closed")(phase)
                ? h.id("limit")
                : undefined
          })
          .disabled(h.props.atCapacity)
          .class(buttonVariants({ size: "sm" }))
          .on("click", Message.Opened())
          .children(
            h.svg
              .attrs({
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "2",
                "aria-hidden": "true"
              })
              .children(h.path.attr("d", "M12 5v14M5 12h14")),
            "Create team"
          ),
      h.props.allowed &&
        h.props.atCapacity &&
        Phase.is("Closed")(phase) &&
        h.p
          .id(h.id("limit"))
          .attr("role", "status")
          .class("self-center text-sm text-destructive")
          .children(copy.limit),
      !Phase.is("Closed")(phase) && createDialog(h, phase)
    )
})
