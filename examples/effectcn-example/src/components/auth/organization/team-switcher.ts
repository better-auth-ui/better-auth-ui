import { Array, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import { buttonVariants } from "#ui/button"
import { organizationIcon } from "./presentation"
import {
  OrganizationUserTeams,
  ReadOrganizationUserTeams,
  UserTeamsResult
} from "./team-switcher-commands"

const props = Schema.Struct({
  organizationId: Schema.String,
  teamId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  allowClear: Schema.optionalKey(Schema.Boolean),
  align: Schema.optionalKey(Schema.Literals(["start", "center", "end"])),
  className: Schema.optionalKey(Schema.String)
})
export type TeamSwitcherProps = typeof props.Type

export const TeamSwitcherEvent = UiSchema.TaggedEnum({
  SelectionChanged: {
    organizationId: Schema.String,
    teamId: Schema.NullOr(Schema.String)
  }
})

const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Ready: {
    snapshot: Schema.Redacted(OrganizationUserTeams),
    open: Schema.Boolean
  },
  Failed: { message: Schema.String, retryable: Schema.Boolean }
})
const Message = UiSchema.TaggedEnum({
  SettledRead: { result: UserTeamsResult },
  OpenedChoices: {},
  DismissedChoices: {},
  PickedChoice: { value: Schema.String },
  RetriedRead: {}
})

const read = (organizationId: string) =>
  ReadOrganizationUserTeams.make({ organizationId }).pipe(
    Command.map((result) => Message.SettledRead({ result }))
  )

const Def = Html.component({
  name: "TeamSwitcherContent",
  props,
  model: Phase,
  message: Message,
  events: TeamSwitcherEvent,
  restore: false
})

const choiceClass =
  "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
const clear = "clear"
const teamValue = (id: string) => `team:${id}`
const unavailable = Phase.Failed({
  message: "Could not load teams.",
  retryable: true
})

const teamIcon = Def.fragment((h) =>
  h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
    .class("size-4 shrink-0 text-muted-foreground")
    .children(
      h.path.attr(
        "d",
        "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
      ),
      h.circle.attrs({ cx: "9", cy: "7", r: "4" })
    )
)

const choices = Def.fragment((h, phase: typeof Phase.Type) => {
  const ready = Phase.is("Ready")(phase)
  const teams = ready ? Redacted.value(phase.snapshot).teams : []
  const selected = Array.findFirst(teams, (team) => team.id === h.props.teamId)
  const label = Phase.is("Loading")(phase)
    ? "Loading teams…"
    : Option.match(selected, {
        onNone: () => "Select team",
        onSome: (team) => team.name
      })
  const items = [
    ...(ready && h.props.allowClear !== false
      ? [{ value: clear, label: "All teams", checked: h.props.teamId == null }]
      : []),
    ...Array.map(teams, (team) => ({
      value: teamValue(team.id),
      label: team.name,
      checked: team.id === h.props.teamId
    }))
  ]
  return Menu(h, {
    props: {
      open: ready && phase.open,
      disabled: !ready,
      items,
      align: h.props.align ?? "start",
      sideOffset: 4,
      modal: false
    },
    onEmit: {
      RequestedOpen: () => Message.OpenedChoices(),
      RequestedClose: () => Message.DismissedChoices(),
      Picked: ({ value }) => Message.PickedChoice({ value }),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined
    },
    view: (menu) =>
      h.div.class("min-w-0").children(
        menu
          .trigger({
            element: h.button
              .id(h.id("team-trigger"))
              .attr("aria-label", `Switch team: ${label}`)
          })
          .class(
            buttonVariants({
              variant: "outline",
              class:
                "min-w-0 max-w-full justify-between gap-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            })
          )
          .children(
            teamIcon(h),
            h.span.class("min-w-0 truncate").children(label),
            organizationIcon(h, "chevrons").class("text-muted-foreground")
          ),
        menu
          .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
          .children(
            menu
              .popup(h.div)
              .class(
                "min-w-[min(14rem,90vw)] max-w-[min(20rem,90vw)] rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
              )
              .children(
                menu.radioGroup(h.div).children(
                  Array.map(items, (item) =>
                    menu
                      .radioItem({
                        element: h.div.key(item.value),
                        value: item.value,
                        closeOnClick: true
                      })
                      .class(choiceClass)
                      .children(
                        h.span
                          .class("min-w-0 flex-1 wrap-anywhere")
                          .children(item.label),
                        item.checked && organizationIcon(h, "check")
                      )
                  )
                ),
                ready &&
                  Array.isReadonlyArrayEmpty(teams) &&
                  h.p
                    .class("px-2 py-1.5 text-sm text-muted-foreground")
                    .children("No teams")
              )
          )
      )
  })
})

const TeamSwitcherContent = Def.make({
  init: ($) => $.set(Phase.Loading()).run(read($.props.organizationId)),
  update: {
    SettledRead: ($, { result }) => {
      if (!Phase.is("Loading")($.model)) return $
      return $.set(
        UserTeamsResult.match(result, {
          Loaded: ({ snapshot }) =>
            Redacted.value(snapshot).organizationId === $.props.organizationId
              ? Phase.Ready({ snapshot, open: false })
              : unavailable,
          SignedOut: () =>
            Phase.Failed({
              message: "Sign in to view your teams.",
              retryable: false
            }),
          NotFound: () =>
            Phase.Failed({
              message: "Teams are not available for this organization.",
              retryable: false
            }),
          Unavailable: () => unavailable
        })
      )
    },
    OpenedChoices: ($) =>
      Phase.is("Ready")($.model)
        ? $.set(Phase.Ready({ snapshot: $.model.snapshot, open: true }))
        : $,
    DismissedChoices: ($) =>
      Phase.is("Ready")($.model)
        ? $.set(Phase.Ready({ snapshot: $.model.snapshot, open: false }))
        : $,
    PickedChoice: ($, { value }) => {
      const phase = $.model
      if (!Phase.is("Ready")(phase) || !phase.open) return $
      const { organizationId, teams } = Redacted.value(phase.snapshot)
      const settled = $.set(
        Phase.Ready({ snapshot: phase.snapshot, open: false })
      )
      if (value === clear && $.props.allowClear !== false) {
        return settled.emit(
          TeamSwitcherEvent.SelectionChanged({ organizationId, teamId: null })
        )
      }
      const picked = Array.findFirst(
        teams,
        (team) => teamValue(team.id) === value
      )
      return Option.isSome(picked)
        ? settled.emit(
            TeamSwitcherEvent.SelectionChanged({
              organizationId,
              teamId: picked.value.id
            })
          )
        : settled
    },
    RetriedRead: ($) =>
      Phase.is("Failed")($.model) && $.model.retryable
        ? $.set(Phase.Loading()).run(read($.props.organizationId))
        : $
  },
  view: (h, phase) =>
    h.div
      .class("flex min-w-0 flex-col items-start gap-2", h.props.className)
      .children(
        choices(h, phase),
        Phase.is("Loading")(phase) &&
          h.p
            .attr("role", "status")
            .class("sr-only")
            .children("Loading teams…"),
        Phase.is("Failed")(phase) &&
          h.p
            .attr("role", "alert")
            .class("text-sm text-muted-foreground")
            .children(phase.message),
        Phase.is("Failed")(phase) &&
          phase.retryable &&
          h.button
            .attr("type", "button")
            .class(buttonVariants({ variant: "outline", size: "sm" }))
            .on("click", Message.RetriedRead())
            .children("Try again")
      )
})

export const TeamSwitcher = Html.component({
  name: "TeamSwitcher",
  props,
  model: Schema.Null,
  message: TeamSwitcherEvent,
  events: TeamSwitcherEvent,
  restore: false
}).make({
  init: () => null,
  update: { SelectionChanged: ($, event) => $.emit(event) },
  view: (h) =>
    TeamSwitcherContent(h, {
      key: h.props.organizationId,
      props: h.props,
      onEmit: { SelectionChanged: (event) => event }
    })
})
