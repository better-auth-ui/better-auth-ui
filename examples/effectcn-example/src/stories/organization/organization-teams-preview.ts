import { Effect, Layer, Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
import { OrganizationTeams } from "../../components/auth/organization/organization-teams"
import {
  ReadTeamCatalogue,
  TeamCatalogueResult
} from "../../components/auth/organization/team-catalogue-commands"
import {
  CreateTeam,
  TeamCreateResult
} from "../../components/auth/organization/team-create-commands"
import {
  AddTeamMember,
  ReadTeamMemberCandidates,
  TeamMemberAddResult,
  TeamMemberCandidatesResult,
  teamCandidatePageSize
} from "../../components/auth/organization/team-member-add-commands"
import {
  RemoveTeamMember,
  TeamMemberRemoveResult
} from "../../components/auth/organization/team-member-remove-commands"
import {
  RemoveTeam,
  TeamRemovalResult
} from "../../components/auth/organization/team-removal-commands"
import {
  RenameTeam,
  TeamRenameResult
} from "../../components/auth/organization/team-rename-commands"
import {
  ReadTeamRoster,
  TeamRosterResult
} from "../../components/auth/organization/team-roster-commands"
import { renderPreviewCanvas } from "./preview-canvas"

const organizationId = "organization-teams-preview"
const maximumTeams = 3
const maximumMembersPerTeam = 3
const sampleCandidates = [
  { userId: "avery", label: "Avery Parker" },
  { userId: "jordan", label: "Jordan Rivera" },
  { userId: "sam-finance", label: "Sam Morgan" },
  { userId: "sam-ops", label: "Sam Morgan" }
]
const sampleTeams = [
  { id: "design-studio", name: "Design studio", canListMembers: true },
  { id: "customer-support", name: "Customer support", canListMembers: false }
]

export function renderOrganizationTeamsPreview(
  state: "catalogue" | "empty" | "denied" = "catalogue"
) {
  let teams = state === "empty" ? [] : sampleTeams
  let nextTeam = 0
  let nextAssignment = 0
  const assignments = new Map<
    string,
    readonly { id: string; userId: string; label: string }[]
  >([
    [
      "design-studio",
      [
        { id: "design-avery", userId: "avery", label: "Avery Parker" },
        { id: "design-jordan", userId: "jordan", label: "Jordan Rivera" }
      ]
    ]
  ])
  const command = ReadTeamCatalogue.toLayer(({ organizationId: requested }) =>
    Effect.sync(() =>
      requested !== organizationId || state === "denied"
        ? TeamCatalogueResult.Denied()
        : TeamCatalogueResult.Loaded({
            catalogue: Redacted.make({
              organizationId,
              teams,
              canCreateTeam: true,
              teamLimitReached: teams.length >= maximumTeams,
              canUpdateTeam: true,
              canDeleteTeam: true,
              canAddTeamMember: true,
              canRemoveTeamMember: true
            })
          })
    )
  )
  const roster = ReadTeamRoster.toLayer(
    ({ organizationId: requested, teamId }) =>
      Effect.sync(() =>
        requested === organizationId &&
        teamId === "design-studio" &&
        teams.some(({ id }) => id === teamId) &&
        state === "catalogue"
          ? TeamRosterResult.Loaded({
              roster: Redacted.make({
                organizationId,
                teamId,
                members: (assignments.get(teamId) ?? []).map(
                  ({ id, label }) => ({ id, label })
                )
              })
            })
          : TeamRosterResult.Denied()
      )
  )
  const create = CreateTeam.toLayer(({ organizationId: requested, name }) =>
    Effect.sync(() => {
      if (requested !== organizationId || state === "denied")
        return TeamCreateResult.Denied()
      if (teams.length >= maximumTeams) return TeamCreateResult.LimitReached()
      const team = {
        id: `preview-team-${++nextTeam}`,
        name: Redacted.value(name)
      }
      teams = [...teams, { ...team, canListMembers: false }]
      return TeamCreateResult.Created({
        receipt: Redacted.make({ organizationId, team })
      })
    })
  )
  const rename = RenameTeam.toLayer(
    ({ organizationId: requested, teamId, name }) =>
      Effect.sync(() => {
        const target = teams.find(({ id }) => id === teamId)
        if (requested !== organizationId || state === "denied" || !target)
          return TeamRenameResult.Denied()
        const team = { id: teamId, name: Redacted.value(name) }
        teams = teams.map((row) =>
          row.id === teamId
            ? {
                id: team.id,
                name: team.name,
                canListMembers: row.canListMembers
              }
            : row
        )
        return TeamRenameResult.Renamed({
          receipt: Redacted.make({ organizationId, team })
        })
      })
  )
  const remove = RemoveTeam.toLayer(({ organizationId: requested, teamId }) =>
    Effect.sync(() => {
      if (
        requested !== organizationId ||
        state === "denied" ||
        !teams.some(({ id }) => id === teamId)
      )
        return TeamRemovalResult.Denied()
      if (teams.length <= 1) return TeamRemovalResult.LastTeam()
      teams = teams.filter(({ id }) => id !== teamId)
      assignments.delete(teamId)
      return TeamRemovalResult.Removed({
        receipt: { organizationId, teamId, action: "remove" }
      })
    })
  )
  const candidates = ReadTeamMemberCandidates.toLayer(
    ({ organizationId: requested, teamId, after }) =>
      Effect.sync(() => {
        if (
          requested !== organizationId ||
          state === "denied" ||
          !teams.some(({ id }) => id === teamId)
        )
          return TeamMemberCandidatesResult.Denied()
        const assigned = new Set(
          assignments.get(teamId)?.map(({ userId }) => userId)
        )
        const eligible = sampleCandidates.filter(
          ({ userId }) => userId > (after ?? "") && !assigned.has(userId)
        )
        const rows = eligible.slice(0, teamCandidatePageSize)
        return TeamMemberCandidatesResult.Loaded({
          page: Redacted.make({
            organizationId,
            teamId,
            candidates: rows,
            teamMemberLimitReached: assigned.size >= maximumMembersPerTeam,
            nextCursor:
              eligible.length > rows.length
                ? (rows.at(-1)?.userId ?? null)
                : null
          })
        })
      })
  )
  const add = AddTeamMember.toLayer(
    ({ organizationId: requested, teamId, userId }) =>
      Effect.sync(() => {
        const candidate = sampleCandidates.find((row) => row.userId === userId)
        if (
          requested !== organizationId ||
          state === "denied" ||
          !teams.some(({ id }) => id === teamId) ||
          !candidate
        )
          return TeamMemberAddResult.Denied()
        const teamMembers = assignments.get(teamId) ?? []
        const existing = teamMembers.find((row) => row.userId === userId)
        if (!existing && teamMembers.length >= maximumMembersPerTeam)
          return TeamMemberAddResult.LimitReached()
        const teamMemberId =
          existing?.id ?? `preview-assignment-${++nextAssignment}`
        if (!existing)
          assignments.set(teamId, [
            ...teamMembers,
            { id: teamMemberId, ...candidate }
          ])
        return TeamMemberAddResult.Added({
          receipt: Redacted.make({
            organizationId,
            teamId,
            userId,
            teamMemberId,
            action: "add"
          })
        })
      })
  )
  const removeMember = RemoveTeamMember.toLayer(
    ({ organizationId: requested, teamId, teamMemberId }) =>
      Effect.sync(() => {
        if (
          requested !== organizationId ||
          state !== "catalogue" ||
          !teams.some(
            ({ id, canListMembers }) => id === teamId && canListMembers
          )
        )
          return TeamMemberRemoveResult.Denied()
        const members = assignments.get(teamId) ?? []
        const target = members.find(({ id }) => id === teamMemberId)
        if (!target) return TeamMemberRemoveResult.Denied()
        assignments.set(
          teamId,
          members.filter(({ id }) => id !== teamMemberId)
        )
        return TeamMemberRemoveResult.Removed({
          receipt: Redacted.make({
            organizationId,
            teamId,
            teamMemberId,
            userId: target.userId,
            action: "remove"
          })
        })
      })
  )
  return renderPreviewCanvas(false, (root) =>
    BrowserHost.mountEffect(OrganizationTeams, { organizationId }, root).pipe(
      Effect.provide(
        Layer.mergeAll(
          command,
          roster,
          create,
          rename,
          remove,
          candidates,
          add,
          removeMember
        )
      )
    )
  )
}
