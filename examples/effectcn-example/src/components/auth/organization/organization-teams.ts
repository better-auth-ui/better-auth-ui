import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  ReadTeamCatalogue,
  TeamCatalogue,
  TeamCatalogueResult
} from "./team-catalogue-commands"
import { TeamCreateAction } from "./team-create-dialog"
import { TeamMemberAddDialog } from "./team-member-add-dialog"
import { TeamRemovalDialog } from "./team-removal-dialog"
import { TeamRenameDialog } from "./team-rename-dialog"
import { TeamRosterAction } from "./team-roster-dialog"

const props = Schema.Struct({ organizationId: Schema.String })
export type OrganizationTeamsProps = typeof props.Type

const Phase = UiSchema.TaggedEnum({
  Suspended: {},
  Loading: {},
  Ready: { catalogue: Schema.Redacted(TeamCatalogue) },
  Denied: {},
  Unavailable: {}
})
const Message = UiSchema.TaggedEnum({
  SettledRead: { revision: Schema.Int, result: TeamCatalogueResult },
  RequestedRefresh: {},
  ReconcileCatalogue: { closed: Schema.Boolean },
  OpenedRename: { teamId: Schema.String },
  ClosedRename: { saved: Schema.Boolean },
  OpenedRemoval: { teamId: Schema.String },
  ClosedRemoval: { removed: Schema.Boolean },
  OpenedMemberAdd: { teamId: Schema.String },
  ClosedMemberAdd: {},
  FocusRefresh: {},
  FocusedRefresh: {},
  ChangedVisibility: { visible: Schema.Boolean }
})
const TeamTarget = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString
})
const Selection = Schema.NullOr(Schema.Redacted(TeamTarget))
const model = Schema.Struct({
  revision: Schema.Int,
  phase: Phase,
  renameTarget: Selection,
  removalTarget: Selection,
  memberAddTarget: Selection,
  returnRenameFocus: Schema.NullOr(Schema.String)
})

const List = Html.component({
  name: "OrganizationTeamsList",
  props,
  model,
  message: Message,
  restore: false
})

const refreshButton = Html.ref("OrganizationTeamsRefresh", "button")
const focusRefresh = HtmlCommand.focus(refreshButton, () =>
  Message.FocusedRefresh()
)

const renameButton = (teamId: string) =>
  Html.ref(`TeamRenameTrigger:${teamId}`, "button")

const removalButton = (teamId: string) =>
  Html.ref(`TeamRemovalTrigger:${teamId}`, "button")

const memberAddButton = (teamId: string) =>
  Html.ref(`TeamMemberAddTrigger:${teamId}`, "button")

function actionableTeam(
  phase: typeof Phase.Type,
  teamId: string,
  capability: "canUpdateTeam" | "canDeleteTeam" | "canAddTeamMember"
) {
  if (!Phase.is("Ready")(phase)) return undefined
  const catalogue = Redacted.value(phase.catalogue)
  return catalogue[capability]
    ? catalogue.teams.find(({ id }) => id === teamId)
    : undefined
}

const focusRenameOrRefresh = (phase: typeof Phase.Type, teamId: string) =>
  actionableTeam(phase, teamId, "canUpdateTeam")
    ? HtmlCommand.focus(renameButton(teamId), () => Message.FocusedRefresh())
    : focusRefresh

const focusRemovalOrRefresh = (phase: typeof Phase.Type, teamId: string) =>
  actionableTeam(phase, teamId, "canDeleteTeam")
    ? HtmlCommand.focus(removalButton(teamId), () => Message.FocusedRefresh())
    : focusRefresh

const read = (organizationId: string, revision: number) =>
  ReadTeamCatalogue.make({ organizationId }).pipe(
    Command.map((result) => Message.SettledRead({ revision, result }))
  )

const teamList = List.fragment(
  (
    h,
    {
      teams,
      canUpdateTeam,
      canDeleteTeam,
      canAddTeamMember,
      canRemoveTeamMember
    }: typeof TeamCatalogue.Type
  ) =>
    h.ul
      .attr("aria-label", "Organization teams")
      .class("min-w-0 rounded-xl border bg-card text-card-foreground")
      .children(
        teams.map(({ id, name, canListMembers }) =>
          h.li
            .key(id)
            .class(
              "flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 last:border-0"
            )
            .children(
              h.div
                .class("min-w-0 flex-[1_1_7rem]")
                .children(
                  h.p.class("text-sm font-medium wrap-anywhere").children(name),
                  h.p.class("text-sm text-muted-foreground").children("Team")
                ),
              (canListMembers ||
                canUpdateTeam ||
                canDeleteTeam ||
                canAddTeamMember) &&
                h.div.class("flex flex-wrap items-center gap-2").children(
                  canListMembers &&
                    TeamRosterAction(h, {
                      key: id,
                      props: {
                        organizationId: h.props.organizationId,
                        teamId: id,
                        teamName: name,
                        canRemoveTeamMember
                      }
                    }),
                  canAddTeamMember &&
                    h.button
                      .ref(memberAddButton(id))
                      .attrs({
                        type: "button",
                        "aria-label": `Add member to ${name}`,
                        "aria-haspopup": "dialog"
                      })
                      .class(buttonVariants({ size: "sm", variant: "outline" }))
                      .on("click", Message.OpenedMemberAdd({ teamId: id }))
                      .children("Add member"),
                  canUpdateTeam &&
                    h.button
                      .ref(renameButton(id))
                      .attrs({
                        type: "button",
                        "aria-label": `Rename ${name}`,
                        "aria-haspopup": "dialog"
                      })
                      .class(buttonVariants({ size: "sm", variant: "outline" }))
                      .on("click", Message.OpenedRename({ teamId: id }))
                      .children("Rename"),
                  canDeleteTeam &&
                    h.button
                      .ref(removalButton(id))
                      .attrs({
                        type: "button",
                        "aria-label": `Delete ${name}`,
                        "aria-haspopup": "dialog"
                      })
                      .class(
                        buttonVariants({
                          size: "sm",
                          variant: "outline",
                          class: "text-destructive hover:text-destructive"
                        })
                      )
                      .on("click", Message.OpenedRemoval({ teamId: id }))
                      .children("Delete")
                )
            )
        )
      )
)

const catalogueBody = List.fragment((h, phase: typeof Phase.Type) =>
  Phase.match(phase, {
    Suspended: () => null,
    Loading: () =>
      h.p
        .attr("role", "status")
        .class("text-sm text-muted-foreground")
        .children("Loading teams…"),
    Denied: () =>
      h.p
        .attr("role", "alert")
        .class("text-sm")
        .children("You do not have access to teams for this organization."),
    Unavailable: () =>
      h.p
        .attr("role", "alert")
        .class("text-sm")
        .children("Could not load teams."),
    Ready: ({ catalogue }) => {
      const { teams } = Redacted.value(catalogue)
      if (teams.length === 0) {
        return h.div
          .attr("role", "status")
          .class("flex flex-col gap-1 rounded-xl border bg-card px-4 py-3")
          .children(
            h.p.class("text-sm font-medium").children("No teams yet."),
            h.p
              .class("text-sm text-muted-foreground")
              .children("This organization has no teams to list.")
          )
      }
      return [
        h.p
          .attr("role", "status")
          .class("sr-only")
          .children(teams.length === 1 ? "1 team." : `${teams.length} teams.`),
        teamList(h, Redacted.value(catalogue))
      ]
    }
  })
)

const renameDialog = List.fragment(
  (h, phase: typeof Phase.Type, target: typeof TeamTarget.Type) =>
    TeamRenameDialog(h, {
      key: target.id,
      props: {
        organizationId: h.props.organizationId,
        teamId: target.id,
        teamName: Redacted.make(target.name),
        allowed: actionableTeam(phase, target.id, "canUpdateTeam") !== undefined
      },
      onEmit: {
        Closed: ({ saved }) => Message.ClosedRename({ saved }),
        RequestedCatalogue: () => Message.ReconcileCatalogue({ closed: false })
      }
    })
)

const removalDialog = List.fragment(
  (h, phase: typeof Phase.Type, target: typeof TeamTarget.Type) =>
    TeamRemovalDialog(h, {
      key: target.id,
      props: {
        organizationId: h.props.organizationId,
        teamId: target.id,
        teamName: Redacted.make(target.name),
        allowed: actionableTeam(phase, target.id, "canDeleteTeam") !== undefined
      },
      onEmit: {
        Closed: ({ removed }) => Message.ClosedRemoval({ removed }),
        RequestedCatalogue: () => Message.ReconcileCatalogue({ closed: false })
      }
    })
)

const memberAddDialog = List.fragment(
  (h, phase: typeof Phase.Type, target: typeof TeamTarget.Type) =>
    TeamMemberAddDialog(h, {
      key: target.id,
      props: {
        organizationId: h.props.organizationId,
        teamId: target.id,
        teamName: Redacted.make(target.name),
        allowed:
          actionableTeam(phase, target.id, "canAddTeamMember") !== undefined
      },
      onEmit: {
        Closed: () => Message.ClosedMemberAdd(),
        RequestedCatalogue: () => Message.ReconcileCatalogue({ closed: false })
      }
    })
)

const OrganizationTeamsList = List.make({
  init: ($) =>
    $.set({
      revision: 0,
      phase: Phase.Loading(),
      renameTarget: null,
      removalTarget: null,
      memberAddTarget: null,
      returnRenameFocus: null
    }).run(read($.props.organizationId, 0)),
  subscriptions: () => [
    HtmlSubscription.onVisibility((visible) =>
      Message.ChangedVisibility({ visible })
    )
  ],
  update: {
    SettledRead: ($, { revision, result }) => {
      if (revision !== $.model.revision || !Phase.is("Loading")($.model.phase))
        return $
      const phase = TeamCatalogueResult.match(result, {
        Denied: () => Phase.Denied(),
        Unavailable: () => Phase.Unavailable(),
        Loaded: ({ catalogue }) =>
          Redacted.value(catalogue).organizationId === $.props.organizationId
            ? Phase.Ready({ catalogue })
            : Phase.Unavailable()
      })
      const { returnRenameFocus } = $.model
      const next = $.evolve({ phase, returnRenameFocus: null })
      return returnRenameFocus === null
        ? next
        : next.run(focusRenameOrRefresh(phase, returnRenameFocus))
    },
    RequestedRefresh: ($) => {
      if (
        Phase.is("Loading")($.model.phase) ||
        Phase.is("Suspended")($.model.phase)
      )
        return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, phase: Phase.Loading() }).run(
        read($.props.organizationId, revision)
      )
    },
    ReconcileCatalogue: ($, { closed }) => {
      if (Phase.is("Suspended")($.model.phase)) return $
      const revision = $.model.revision + 1
      const next = $.evolve({ revision, phase: Phase.Loading() }).run(
        read($.props.organizationId, revision)
      )
      return closed ? next.run(focusRefresh) : next
    },
    OpenedRename: ($, { teamId }) => {
      if (
        $.model.renameTarget ||
        $.model.removalTarget ||
        $.model.memberAddTarget
      )
        return $
      const team = actionableTeam($.model.phase, teamId, "canUpdateTeam")
      return team
        ? $.evolve({
            renameTarget: Redacted.make({ id: team.id, name: team.name })
          })
        : $
    },
    ClosedRename: ($, { saved }) => {
      const { renameTarget, phase, revision } = $.model
      if (renameTarget === null) return $
      const { id } = Redacted.value(renameTarget)
      if (!saved) {
        return $.evolve({ renameTarget: null }).run(
          focusRenameOrRefresh(phase, id)
        )
      }
      const closed = $.evolve({ renameTarget: null, returnRenameFocus: id })
      if (Phase.is("Suspended")(phase)) return closed
      return closed
        .evolve({ revision: revision + 1, phase: Phase.Loading() })
        .run(read($.props.organizationId, revision + 1))
    },
    OpenedRemoval: ($, { teamId }) => {
      if (
        $.model.renameTarget ||
        $.model.removalTarget ||
        $.model.memberAddTarget
      )
        return $
      const team = actionableTeam($.model.phase, teamId, "canDeleteTeam")
      return team
        ? $.evolve({
            removalTarget: Redacted.make({ id: team.id, name: team.name })
          })
        : $
    },
    ClosedRemoval: ($, { removed }) => {
      const { removalTarget, phase, revision } = $.model
      if (removalTarget === null) return $
      const { id } = Redacted.value(removalTarget)
      const closed = $.evolve({ removalTarget: null })
      if (!removed) return closed.run(focusRemovalOrRefresh(phase, id))
      if (Phase.is("Suspended")(phase)) return closed.run(focusRefresh)
      return closed
        .evolve({ revision: revision + 1, phase: Phase.Loading() })
        .run(read($.props.organizationId, revision + 1), focusRefresh)
    },
    OpenedMemberAdd: ($, { teamId }) => {
      if (
        $.model.renameTarget ||
        $.model.removalTarget ||
        $.model.memberAddTarget
      )
        return $
      const team = actionableTeam($.model.phase, teamId, "canAddTeamMember")
      return team
        ? $.evolve({
            memberAddTarget: Redacted.make({ id: team.id, name: team.name })
          })
        : $
    },
    ClosedMemberAdd: ($) => {
      const { memberAddTarget, phase } = $.model
      if (memberAddTarget === null) return $
      const { id } = Redacted.value(memberAddTarget)
      return $.evolve({ memberAddTarget: null }).run(
        actionableTeam(phase, id, "canAddTeamMember")
          ? HtmlCommand.focus(memberAddButton(id), () =>
              Message.FocusedRefresh()
            )
          : focusRefresh
      )
    },
    FocusRefresh: ($) => $.run(focusRefresh),
    FocusedRefresh: ($) => $,
    ChangedVisibility: ($, { visible }) => {
      if (!visible) {
        return $.evolve({ phase: Phase.Suspended() }).run(
          Command.interrupt(ReadTeamCatalogue)
        )
      }
      if (!Phase.is("Suspended")($.model.phase)) return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, phase: Phase.Loading() }).run(
        read($.props.organizationId, revision)
      )
    }
  },
  view: (h, { phase, renameTarget, removalTarget, memberAddTarget }) => {
    const catalogue = Phase.is("Ready")(phase)
      ? Redacted.value(phase.catalogue)
      : undefined
    return h.section
      .attr("aria-labelledby", h.id("title"))
      .class("flex min-w-0 flex-col gap-4")
      .children(
        h.div
          .class("flex flex-wrap items-start justify-between gap-3")
          .children(
            h.div
              .class("flex flex-col gap-1")
              .children(
                h.h2
                  .id(h.id("title"))
                  .class("text-sm font-semibold")
                  .children("Teams"),
                h.p
                  .class("text-sm text-muted-foreground")
                  .children("Teams in this organization.")
              ),
            h.div.class("flex flex-wrap items-start gap-2").children(
              h.button
                .ref(refreshButton)
                .attrs({
                  type: "button",
                  "aria-disabled":
                    Phase.is("Loading")(phase) || Phase.is("Suspended")(phase)
                      ? "true"
                      : undefined
                })
                .class(
                  buttonVariants({
                    size: "sm",
                    variant: "outline",
                    class: "aria-disabled:opacity-50"
                  })
                )
                .on("click", Message.RequestedRefresh())
                .children("Refresh teams"),
              TeamCreateAction(h, {
                props: {
                  organizationId: h.props.organizationId,
                  allowed: catalogue?.canCreateTeam === true,
                  atCapacity: catalogue?.teamLimitReached === true
                },
                onEmit: {
                  Reconcile: ({ closed }) =>
                    Message.ReconcileCatalogue({ closed }),
                  FocusFallback: () => Message.FocusRefresh()
                }
              })
            )
          ),
        catalogueBody(h, phase),
        renameTarget !== null &&
          renameDialog(h, phase, Redacted.value(renameTarget)),
        removalTarget !== null &&
          removalDialog(h, phase, Redacted.value(removalTarget)),
        memberAddTarget !== null &&
          memberAddDialog(h, phase, Redacted.value(memberAddTarget))
      )
  }
})

export const OrganizationTeams = Html.component({
  name: "OrganizationTeams",
  props,
  model: Schema.Null,
  message: Schema.Never,
  restore: false
}).make({
  init: () => null,
  update: ($) => $,
  view: (h) =>
    OrganizationTeamsList(h, { key: h.props.organizationId, props: h.props })
})
