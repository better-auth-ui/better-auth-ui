import { Deferred, Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { resolveOrganizationRoutes } from "../../../organization-route-config"
import { OrganizationTeams } from "./organization-teams"
import {
  ReadTeamCatalogue,
  TeamCatalogueResult,
  type TeamCatalogue
} from "./team-catalogue-commands"
import { CreateTeam, TeamCreateResult } from "./team-create-commands"
import {
  AddTeamMember,
  ReadTeamMemberCandidates,
  TeamMemberAddResult,
  TeamMemberCandidatesResult
} from "./team-member-add-commands"
import {
  RemoveTeamMember,
  TeamMemberRemoveResult
} from "./team-member-remove-commands"
import { RemoveTeam, TeamRemovalResult } from "./team-removal-commands"
import { RenameTeam, TeamRenameResult } from "./team-rename-commands"
import {
  ReadTeamRoster,
  TeamRosterResult,
  type TeamRoster
} from "./team-roster-commands"

const path = (segment: string) => `/organization/@north/${segment}`

it("admits Teams only with its own flag and keeps existing tab routes", () => {
  const roles = { rolesEnabled: true } as const
  const teams = { teamsEnabled: true } as const

  const cases = [
    [{}, false, false],
    [roles, true, false],
    [teams, false, true],
    [{ ...roles, ...teams }, true, true]
  ] as const
  for (const [options, hasRoles, hasTeams] of cases) {
    const routes = resolveOrganizationRoutes(options)
    expect(routes.read(path("settings"))).toStrictEqual({
      slug: "north",
      page: "settings"
    })
    expect(routes.read(path("people"))).toStrictEqual({
      slug: "north",
      page: "people"
    })
    expect(routes.read(path("roles"))).toStrictEqual(
      hasRoles ? { slug: "north", page: "roles" } : undefined
    )
    expect(routes.read(path("teams"))).toStrictEqual(
      hasTeams ? { slug: "north", page: "teams" } : undefined
    )
  }
  const custom = { viewPaths: { organization: { settings: "teams" } } }
  expect(resolveOrganizationRoutes(custom).read(path("teams"))).toStrictEqual({
    slug: "north",
    page: "settings"
  })
  expect(() => resolveOrganizationRoutes({ ...custom, ...teams })).toThrow(
    "Invalid organization view paths"
  )
})

const north = { organizationId: "north" }
const south = { organizationId: "south" }
const design = {
  id: "north-design",
  name: "Design studio",
  canListMembers: true
}
const research = {
  id: "north-research",
  name: "Research",
  canListMembers: false
}
const support = { id: "north-support", name: "Support", canListMembers: true }
const loaded = (
  catalogue: Omit<
    typeof TeamCatalogue.Type,
    | "canCreateTeam"
    | "canUpdateTeam"
    | "canDeleteTeam"
    | "canAddTeamMember"
    | "canRemoveTeamMember"
  >,
  canCreateTeam = false,
  canUpdateTeam = false,
  canDeleteTeam = false,
  canAddTeamMember = false,
  canRemoveTeamMember = false
) =>
  TeamCatalogueResult.Loaded({
    catalogue: Redacted.make({
      ...catalogue,
      canCreateTeam,
      canUpdateTeam,
      canDeleteTeam,
      canAddTeamMember,
      canRemoveTeamMember
    })
  })
const designName = Locator.text(design.name, { exact: true })
const list = HtmlLocator.role("list", { name: "Organization teams" })
const refresh = HtmlLocator.role("button", { name: "Refresh teams" })
const status = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")

function catalogueHarness() {
  const reads: {
    organizationId: string
    reply: Deferred.Deferred<typeof TeamCatalogueResult.Type>
  }[] = []
  const writes: {
    organizationId: string
    name: string
    reply: Deferred.Deferred<typeof TeamCreateResult.Type>
  }[] = []
  const renames: {
    organizationId: string
    teamId: string
    name: string
    reply: Deferred.Deferred<typeof TeamRenameResult.Type>
  }[] = []
  const removals: {
    organizationId: string
    teamId: string
    reply: Deferred.Deferred<typeof TeamRemovalResult.Type>
  }[] = []
  const candidateReads: {
    organizationId: string
    teamId: string
    after: string | null
    reply: Deferred.Deferred<typeof TeamMemberCandidatesResult.Type>
  }[] = []
  const additions: {
    organizationId: string
    teamId: string
    userId: string
    reply: Deferred.Deferred<typeof TeamMemberAddResult.Type>
  }[] = []
  const memberRemovals: {
    scope: typeof RemoveTeamMember.args.Type
    reply: Deferred.Deferred<typeof TeamMemberRemoveResult.Type>
  }[] = []
  const rosters: {
    organizationId: string
    teamId: string
    reply: Deferred.Deferred<typeof TeamRosterResult.Type>
  }[] = []
  return {
    layer: Layer.mergeAll(
      TestHost.layer(),
      ReadTeamMemberCandidates.toLayer(({ organizationId, teamId, after }) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof TeamMemberCandidatesResult.Type>()
          candidateReads.push({ organizationId, teamId, after, reply })
          return yield* Deferred.await(reply)
        })
      ),
      AddTeamMember.toLayer(({ organizationId, teamId, userId }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamMemberAddResult.Type>()
          additions.push({ organizationId, teamId, userId, reply })
          return yield* Deferred.await(reply)
        })
      ),
      RemoveTeamMember.toLayer((scope) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof TeamMemberRemoveResult.Type>()
          memberRemovals.push({ scope, reply })
          return yield* Deferred.await(reply)
        })
      ),
      RemoveTeam.toLayer(({ organizationId, teamId }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamRemovalResult.Type>()
          removals.push({ organizationId, teamId, reply })
          return yield* Deferred.await(reply)
        })
      ),
      RenameTeam.toLayer(({ organizationId, teamId, name }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamRenameResult.Type>()
          renames.push({
            organizationId,
            teamId,
            name: Redacted.value(name),
            reply
          })
          return yield* Deferred.await(reply)
        })
      ),
      CreateTeam.toLayer(({ organizationId, name }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamCreateResult.Type>()
          writes.push({ organizationId, name: Redacted.value(name), reply })
          return yield* Deferred.await(reply)
        })
      ),
      ReadTeamRoster.toLayer(({ organizationId, teamId }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamRosterResult.Type>()
          rosters.push({ organizationId, teamId, reply })
          return yield* Deferred.await(reply)
        })
      ),
      ReadTeamCatalogue.toLayer(({ organizationId }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof TeamCatalogueResult.Type>()
          reads.push({ organizationId, reply })
          return yield* Deferred.await(reply)
        })
      )
    ),
    ids: () => reads.map(({ organizationId }) => organizationId),
    candidateReads: () =>
      candidateReads.map(({ organizationId, teamId, after }) => ({
        organizationId,
        teamId,
        after
      })),
    candidateReply: (
      index: number,
      result: typeof TeamMemberCandidatesResult.Type
    ) => {
      const read = candidateReads[index]
      if (!read) throw new Error(`Missing candidate request ${index}`)
      return Deferred.succeed(read.reply, result)
    },
    additions: () =>
      additions.map(({ organizationId, teamId, userId }) => ({
        organizationId,
        teamId,
        userId
      })),
    addReply: (index: number, result: typeof TeamMemberAddResult.Type) => {
      const write = additions[index]
      if (!write) throw new Error(`Missing member add request ${index}`)
      return Deferred.succeed(write.reply, result)
    },
    removals: () =>
      removals.map(({ organizationId, teamId }) => ({
        organizationId,
        teamId
      })),
    removalReply: (index: number, result: typeof TeamRemovalResult.Type) => {
      const read = removals[index]
      if (!read) throw new Error(`Missing removal request ${index}`)
      return Deferred.succeed(read.reply, result)
    },
    renames: () =>
      renames.map(({ organizationId, teamId, name }) => ({
        organizationId,
        teamId,
        name
      })),
    renameReply: (index: number, result: typeof TeamRenameResult.Type) => {
      const read = renames[index]
      if (!read) throw new Error(`Missing rename request ${index}`)
      return Deferred.succeed(read.reply, result)
    },
    writes: () =>
      writes.map(({ organizationId, name }) => ({ organizationId, name })),
    writeReply: (index: number, result: typeof TeamCreateResult.Type) => {
      const write = writes[index]
      if (!write) throw new Error(`Missing create request ${index}`)
      return Deferred.succeed(write.reply, result)
    },
    memberRemovals: () => memberRemovals.map(({ scope }) => scope),
    memberRemovalReply: (result: typeof TeamMemberRemoveResult.Type) => {
      const write = memberRemovals[0]
      if (!write) throw new Error("Missing roster removal request")
      return Deferred.succeed(write.reply, result)
    },
    rosterScopes: () =>
      rosters.map(({ organizationId, teamId }) => ({ organizationId, teamId })),
    rosterReply: (index: number, result: typeof TeamRosterResult.Type) => {
      const read = rosters[index]
      if (!read) throw new Error(`Missing roster request ${index}`)
      return Deferred.succeed(read.reply, result)
    },
    reply: (index: number, result: typeof TeamCatalogueResult.Type) => {
      const read = reads[index]
      if (!read) throw new Error(`Missing catalogue request ${index}`)
      return Deferred.succeed(read.reply, result)
    }
  }
}

it("replaces the list immediately when the opened scope changes and ignores late rows", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Teams" }))
          .toExist()
        yield* play.expect(status).toHaveText("Loading teams…")
        yield* play.expect(list).toBeAbsent()
        yield* reads.reply(0, loaded({ ...north, teams: [design] }))
        yield* play.expect(Locator.inside(list, designName)).toExist()
        yield* play.click(refresh)
        yield* play.expect(designName).toBeAbsent()
        play.root.setProps(south)
        yield* TestHost.settle
        yield* reads.reply(1, loaded({ ...north, teams: [design] }))
        yield* play.expect(list).toBeAbsent()
        yield* reads.reply(2, loaded({ ...north, teams: [design] }))
        yield* play.expect(alert).toHaveText("Could not load teams.")
        yield* play.expect(list).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.reply(3, loaded({ ...south, teams: [] }))
        yield* play
          .expect(Locator.text("No teams yet.", { exact: true }))
          .toExist()
        yield* play.expect(alert).toBeAbsent()
        expect(reads.ids()).toStrictEqual(["north", "north", "south", "south"])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("discards hidden rows and rechecks membership before showing the list again", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(0, loaded({ ...north, teams: [design] }))
        yield* play.expect(designName).toExist()
        yield* TestHost.setVisible(false)
        yield* play.expect(list).toBeAbsent()
        expect(reads.ids()).toStrictEqual(["north"])
        yield* TestHost.setVisible(true)
        yield* play.expect(status).toHaveText("Loading teams…")
        yield* reads.reply(1, TeamCatalogueResult.Denied())
        yield* play
          .expect(alert)
          .toHaveText("You do not have access to teams for this organization.")
        yield* play.expect(designName).toBeAbsent()
        expect(reads.ids()).toStrictEqual(["north", "north"])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const rosterLoaded = (roster: typeof TeamRoster.Type) =>
  TeamRosterResult.Loaded({ roster: Redacted.make(roster) })
const rosterTrigger = (team: string) =>
  HtmlLocator.role("button", { name: `View members of ${team}` })
const rosterRefresh = HtmlLocator.role("button", {
  name: "Refresh team members"
})
const closeRoster = HtmlLocator.role("button", { name: "Close" })
const memberName = Locator.text("Design member", { exact: true })
const designScope = { ...north, teamId: design.id }
const designRoster = {
  ...designScope,
  members: [{ id: "design-member", label: "Design member" }]
}

it("loads a roster only on open, clears old labels on recheck, and separates denied from empty", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(0, loaded({ ...north, teams: [design, research] }))
        yield* play.expect(rosterTrigger(design.name)).toExist()
        yield* play.expect(rosterTrigger(research.name)).toBeAbsent()
        expect(reads.rosterScopes()).toStrictEqual([])
        yield* play.click(rosterTrigger(design.name))
        yield* play
          .expect(Locator.text("Loading team members…", { exact: true }))
          .toExist()
        yield* reads.rosterReply(0, rosterLoaded(designRoster))
        yield* play.expect(memberName).toExist()
        yield* play.click(rosterRefresh)
        yield* play.expect(memberName).toBeAbsent()
        yield* reads.rosterReply(1, TeamRosterResult.Denied())
        yield* play
          .expect(alert)
          .toHaveText("You do not have access to this team’s members.")
        yield* play.expect(memberName).toBeAbsent()
        yield* play.click(rosterRefresh)
        yield* reads.rosterReply(
          2,
          rosterLoaded({ ...designScope, members: [] })
        )
        yield* play
          .expect(Locator.text("No team members yet.", { exact: true }))
          .toExist()
        yield* play.expect(alert).toBeAbsent()
        yield* play.click(closeRoster)
        yield* play.expect(closeRoster).toBeAbsent()
        expect(reads.rosterScopes()).toStrictEqual([
          designScope,
          designScope,
          designScope
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const memberRemoveAction = HtmlLocator.role("button", {
  name: "Remove Design member"
})
const memberRemoveDialog = HtmlLocator.role("alertdialog", {
  name: "Remove team member"
})

it("shows removal only with both capabilities and opens a named confirmation", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(0, loaded({ ...north, teams: [design, research] }))
        yield* play.click(rosterTrigger(design.name))
        yield* reads.rosterReply(0, rosterLoaded(designRoster))
        yield* play.expect(memberRemoveAction).toBeAbsent()
        yield* play.click(closeRoster)
        yield* play.click(refresh)
        yield* reads.reply(
          1,
          loaded(
            { ...north, teams: [design, research] },
            false,
            false,
            false,
            false,
            true
          )
        )
        yield* play.expect(rosterTrigger(research.name)).toBeAbsent()
        yield* play.click(rosterTrigger(design.name))
        yield* reads.rosterReply(1, rosterLoaded(designRoster))
        yield* play.click(memberRemoveAction)
        yield* play.expect(memberRemoveDialog).toExist()
        yield* play
          .expect(Locator.inside(memberRemoveDialog, memberName))
          .toExist()
        yield* play.click(
          Locator.inside(
            memberRemoveDialog,
            HtmlLocator.role("button", { name: "Cancel" })
          )
        )
        yield* play.expect(memberRemoveDialog).toBeAbsent()
        yield* play.expect(memberRemoveAction).toExist()
        expect(reads.rosterScopes()).toStrictEqual([designScope, designScope])
        expect(reads.memberRemovals()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it.each(["denied", "wrong receipt"] as const)(
  "clears stale roster rows after %s without retry",
  (outcome) => {
    const reads = catalogueHarness()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationTeams, north)
          yield* reads.reply(
            0,
            loaded(
              { ...north, teams: [design] },
              false,
              false,
              false,
              false,
              true
            )
          )
          yield* play.click(rosterTrigger(design.name))
          yield* reads.rosterReply(0, rosterLoaded(designRoster))
          yield* play.click(memberRemoveAction)
          const form = HtmlLocator.role("form", { name: "Remove team member" })
          yield* play.submit(form)
          yield* play.submit(form)
          const submitted = [{ ...designScope, teamMemberId: "design-member" }]
          expect(reads.memberRemovals()).toStrictEqual(submitted)
          if (outcome === "denied") {
            yield* reads.memberRemovalReply(TeamMemberRemoveResult.Denied())
            yield* play
              .expect(alert)
              .toHaveText("You do not have access to remove this team member.")
          } else {
            yield* reads.memberRemovalReply(
              TeamMemberRemoveResult.Removed({
                receipt: Redacted.make({
                  ...designScope,
                  teamMemberId: "another-assignment",
                  userId: "person",
                  action: "remove"
                })
              })
            )
            yield* play
              .expect(alert)
              .toHaveText(
                "Could not confirm removal. Check the refreshed roster before trying again."
              )
            yield* play.expect(memberName).toBeAbsent()
          }
          expect(reads.rosterScopes()).toStrictEqual(
            outcome === "denied" ? [designScope] : [designScope, designScope]
          )
          if (outcome === "denied") {
            yield* play.click(rosterRefresh)
            yield* reads.rosterReply(1, rosterLoaded(designRoster))
            yield* play.expect(memberName).toExist()
            yield* play.expect(memberRemoveAction).toBeAbsent()
          } else {
            yield* reads.rosterReply(
              1,
              rosterLoaded({ ...designScope, members: [] })
            )
          }
          yield* play.expect(memberRemoveDialog).toBeAbsent()
          expect(reads.memberRemovals()).toStrictEqual(submitted)
        })
      ).pipe(Effect.provide(reads.layer))
    )
  }
)

it("ignores late rows after close, wrong-team rows, and rows from an old organization", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(0, loaded({ ...north, teams: [design, support] }))
        yield* play.expect(rosterTrigger(design.name)).toExist()
        yield* play.click(rosterTrigger(design.name))
        yield* play.click(closeRoster)
        yield* play.click(rosterTrigger(support.name))
        yield* reads.rosterReply(0, rosterLoaded(designRoster))
        yield* play.expect(memberName).toBeAbsent()
        yield* reads.rosterReply(1, rosterLoaded(designRoster))
        yield* play.expect(alert).toHaveText("Could not load team members.")
        yield* play.click(rosterRefresh)
        play.root.setProps(south)
        yield* TestHost.settle
        yield* play.expect(closeRoster).toBeAbsent()
        yield* reads.rosterReply(
          2,
          rosterLoaded({ ...designRoster, teamId: support.id })
        )
        yield* play.expect(memberName).toBeAbsent()
        yield* reads.reply(1, loaded({ ...south, teams: [support] }))
        yield* play.expect(rosterTrigger(support.name)).toExist()
        expect(reads.rosterScopes()).toStrictEqual([
          designScope,
          { ...north, teamId: support.id },
          { ...north, teamId: support.id }
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const addScope = { ...north, teamId: research.id }
const addTrigger = HtmlLocator.role("button", {
  name: "Add member to Research"
})
const addForm = HtmlLocator.role("form", { name: "Add team member" })
const memberPicker = HtmlLocator.label("Organization member")
const memberA = { userId: "member-a", label: "Same name" }
const memberB = { userId: "member-b", label: "Same name" }
const savedSelection = Locator.text("Selected member: Same name (member-a)", {
  exact: true
})
const membersPage = (
  rows: readonly { readonly userId: string; readonly label: string }[],
  nextCursor: string | null = null,
  teamMemberLimitReached?: boolean
) =>
  TeamMemberCandidatesResult.Loaded({
    page: Redacted.make({
      ...addScope,
      candidates: rows,
      nextCursor,
      ...(teamMemberLimitReached !== undefined && { teamMemberLimitReached })
    })
  })

it("blocks edits and submits at observed capacity, but can read a reopened seat", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(
          0,
          loaded(northCatalogue(), false, false, false, true)
        )
        yield* play.click(addTrigger)
        yield* reads.candidateReply(
          0,
          membersPage([memberA], memberA.userId, true)
        )
        yield* play
          .expect(alert)
          .toHaveText("You have reached the member limit for this team.")
        yield* play.expect(memberPicker).toBeDisabled()
        yield* play
          .expect(HtmlLocator.role("button", { name: "Load more members" }))
          .toBeAbsent()
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([])
        yield* play.click(
          HtmlLocator.role("button", { name: "Refresh candidates" })
        )
        yield* reads.candidateReply(
          1,
          membersPage([memberA, memberB], null, false)
        )
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(memberPicker).toHaveValue("")
        yield* play.change(memberPicker, memberB.userId)
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([
          { ...addScope, userId: memberB.userId }
        ])
        expect(reads.candidateReads()).toStrictEqual([
          { ...addScope, after: null },
          { ...addScope, after: null }
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("keeps the selected identity and rereads exactly once after a seat refusal", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(
          0,
          loaded(northCatalogue(), false, false, false, true)
        )
        yield* play.click(addTrigger)
        yield* reads.candidateReply(
          0,
          membersPage([memberA, memberB], null, false)
        )
        yield* play.change(memberPicker, memberA.userId)
        yield* play.submit(addForm)
        yield* reads.addReply(0, TeamMemberAddResult.LimitReached())
        yield* play
          .expect(alert)
          .toHaveText("You have reached the member limit for this team.")
        yield* play.expect(savedSelection).toExist()
        yield* play.submit(addForm)
        yield* reads.candidateReply(1, membersPage([memberA], null, true))
        yield* play
          .expect(alert)
          .toHaveText("You have reached the member limit for this team.")
        yield* play.expect(memberPicker).toHaveValue("")
        yield* play.expect(memberPicker).toBeDisabled()
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([
          { ...addScope, userId: memberA.userId }
        ])
        expect(reads.candidateReads()).toStrictEqual([
          { ...addScope, after: null },
          { ...addScope, after: null }
        ])
        expect(reads.ids()).toStrictEqual([north.organizationId])
        expect(reads.rosterScopes()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("clears all options and requires a new selection after a denied continuation", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(
          0,
          loaded(northCatalogue(), false, false, false, true)
        )
        yield* play.expect(addTrigger).toExist()
        yield* play.expect(rosterTrigger(research.name)).toBeAbsent()
        yield* play.click(addTrigger)
        yield* reads.candidateReply(0, membersPage([memberA], memberA.userId))
        const more = HtmlLocator.role("button", { name: "Load more members" })
        yield* play.expect(more).toExist()
        yield* play.change(memberPicker, memberA.userId)
        yield* play.click(more)
        yield* reads.candidateReply(1, TeamMemberCandidatesResult.Denied())
        yield* play
          .expect(alert)
          .toHaveText("You do not have access to eligible members.")
        yield* play
          .expect(HtmlLocator.role("option", { name: "Same name" }))
          .toBeAbsent()
        yield* play.expect(savedSelection).toExist()
        yield* play.click(
          HtmlLocator.role("button", { name: "Refresh candidates" })
        )
        yield* reads.candidateReply(2, membersPage([memberA, memberB]))
        yield* play
          .expect(HtmlLocator.role("option", { name: "Same name (member-a)" }))
          .toExist()
        yield* play
          .expect(HtmlLocator.role("option", { name: "Same name (member-b)" }))
          .toExist()
        yield* play.expect(memberPicker).toHaveValue("")
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([])
        yield* play.change(memberPicker, memberB.userId)
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([
          { ...addScope, userId: memberB.userId }
        ])
        expect(reads.candidateReads()).toStrictEqual([
          { ...addScope, after: null },
          { ...addScope, after: memberA.userId },
          { ...addScope, after: null }
        ])
        expect(reads.rosterScopes()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

function northCatalogue() {
  return { ...north, teams: [research] }
}

it("retains the denied assignment identity without retrying, even when the candidate read is also denied", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(
          0,
          loaded(northCatalogue(), false, false, false, true)
        )
        yield* play.expect(addTrigger).toExist()
        yield* play.click(addTrigger)
        yield* reads.candidateReply(0, membersPage([memberA, memberB]))
        yield* play
          .expect(HtmlLocator.role("option", { name: "Same name (member-a)" }))
          .toExist()
        yield* play.change(memberPicker, memberA.userId)
        yield* play.submit(addForm)
        yield* play.submit(addForm)
        yield* reads.addReply(0, TeamMemberAddResult.Denied())
        yield* play.expect(savedSelection).toExist()
        yield* reads.candidateReply(1, TeamMemberCandidatesResult.Denied())
        yield* reads.reply(1, loaded(northCatalogue()))
        yield* play
          .expect(
            Locator.text(
              "You cannot add this organization member to the team.",
              { exact: true }
            )
          )
          .toExist()
        yield* play.expect(savedSelection).toExist()
        yield* play.submit(addForm)
        expect(reads.additions()).toStrictEqual([
          { ...addScope, userId: memberA.userId }
        ])
        yield* play.click(HtmlLocator.role("button", { name: "Cancel" }))
        yield* play.expect(addForm).toBeAbsent()
        yield* play.expect(addTrigger).toBeAbsent()
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const deleteTrigger = HtmlLocator.role("button", {
  name: "Delete Design studio"
})
const deleteForm = HtmlLocator.role("form", { name: "Delete team" })

it.each([
  {
    label: "a denial",
    outcome: TeamRemovalResult.Denied(),
    message: "You do not have permission to delete this team.",
    canDelete: false
  },
  {
    label: "a mismatched receipt",
    outcome: TeamRemovalResult.Removed({
      receipt: { ...north, teamId: research.id, action: "remove" }
    }),
    message:
      "Could not confirm deletion. Check the team list before trying again.",
    canDelete: true
  }
])(
  "keeps the exact target after $label and blocks a repeat confirmation",
  ({ outcome, message, canDelete }) => {
    const reads = catalogueHarness()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationTeams, north)
          const catalogue = { ...north, teams: [design, research] }
          yield* reads.reply(0, loaded(catalogue, true, true))
          yield* play.expect(Locator.inside(list, designName)).toExist()
          yield* play.expect(deleteTrigger).toBeAbsent()
          yield* play.click(refresh)
          yield* reads.reply(1, loaded(catalogue, false, false, true))
          yield* play.expect(deleteTrigger).toExist()
          yield* play.click(deleteTrigger)
          yield* play.expect(Locator.inside(deleteForm, designName)).toExist()
          expect(reads.removals()).toStrictEqual([])
          yield* play.submit(deleteForm)
          yield* play.submit(deleteForm)
          expect(reads.removals()).toStrictEqual([designScope])
          yield* reads.removalReply(0, outcome)
          yield* play.expect(alert).toHaveText(message)
          expect(reads.ids()).toStrictEqual(["north", "north", "north"])
          yield* reads.reply(2, loaded(catalogue, false, false, canDelete))
          yield* TestHost.settle
          yield* play.submit(deleteForm)
          yield* play.click(HtmlLocator.role("button", { name: "Cancel" }))
          yield* play.expect(deleteForm).toBeAbsent()
          yield* play.expect(Locator.inside(list, designName)).toExist()
          expect(reads.removals()).toStrictEqual([designScope])
          if (!canDelete) yield* play.expect(deleteTrigger).toBeAbsent()
        })
      ).pipe(Effect.provide(reads.layer))
    )
  }
)

const renameTrigger = (name: string) =>
  HtmlLocator.role("button", { name: `Rename ${name}` })

it("shows team rename only when the opened catalogue advertises update permission", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        yield* reads.reply(
          0,
          loaded({ ...north, teams: [design, research] }, true)
        )
        yield* play.expect(Locator.inside(list, designName)).toExist()
        yield* play.expect(renameTrigger(design.name)).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.reply(
          1,
          loaded({ ...north, teams: [design, research] }, false, true)
        )
        yield* play.expect(renameTrigger(design.name)).toExist()
        yield* play.expect(renameTrigger(research.name)).toExist()
        expect(reads.ids()).toStrictEqual(["north", "north"])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const renameForm = HtmlLocator.role("form", { name: "Rename team" })

it.each([
  {
    label: "denial",
    outcome: TeamRenameResult.Denied(),
    message: "You do not have permission to rename this team.",
    recheck: true,
    allowed: false
  },
  {
    label: "a known failure",
    outcome: TeamRenameResult.Unavailable(),
    message: "Could not rename the team. Try again.",
    recheck: false,
    allowed: true
  },
  {
    label: "a mismatched receipt",
    outcome: TeamRenameResult.Renamed({
      receipt: Redacted.make({
        ...north,
        team: { id: support.id, name: "New name" }
      })
    }),
    message:
      "Could not confirm rename. Check the team list before trying again.",
    recheck: true,
    allowed: true
  }
])(
  "keeps the scoped rename draft after $label and never submits again automatically",
  ({ outcome, message, recheck, allowed }) => {
    const reads = catalogueHarness()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationTeams, north)
          yield* reads.reply(
            0,
            loaded({ ...north, teams: [design, support] }, false, true)
          )
          const trigger = renameTrigger(design.name)
          yield* play.expect(trigger).toExist()
          yield* play.click(trigger)
          yield* play.expect(teamName).toHaveValue(design.name)
          yield* play.type(teamName, "  New name  ")
          yield* play.submit(renameForm)
          yield* play.submit(renameForm)
          const submitted = [{ ...north, teamId: design.id, name: "New name" }]
          expect(reads.renames()).toStrictEqual(submitted)
          yield* reads.renameReply(0, outcome)
          yield* play.expect(alert).toHaveText(message)
          yield* play.expect(teamName).toHaveValue("  New name  ")
          expect(reads.ids()).toStrictEqual(
            recheck ? ["north", "north"] : ["north"]
          )
          if (recheck) {
            yield* reads.reply(
              1,
              loaded({ ...north, teams: [design, support] }, false, allowed)
            )
            yield* TestHost.settle
            yield* play.submit(renameForm)
          }
          expect(reads.renames()).toStrictEqual(submitted)
          yield* play.expect(teamName).toHaveValue("  New name  ")
          yield* play.click(cancel)
          yield* play.expect(teamName).toBeAbsent()
          yield* play.expect(list).toExist()
          if (!allowed) yield* play.expect(trigger).toBeAbsent()
        })
      ).pipe(Effect.provide(reads.layer))
    )
  }
)

const createTrigger = HtmlLocator.role("button", { name: "Create team" })
const createForm = HtmlLocator.role("form", { name: "Create team" })
const teamName = HtmlLocator.label("Name")
const cancel = HtmlLocator.role("button", { name: "Cancel" })

it("keeps permission separate from a known full catalogue and blocks opening create", () => {
  const reads = catalogueHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationTeams, north)
        const full = { ...north, teams: [design], teamLimitReached: true }
        const notice = Locator.text(
          "You have reached the team limit for this organization.",
          { exact: true }
        )
        yield* reads.reply(0, loaded(full, true))
        yield* play.expect(createTrigger).toBeDisabled()
        yield* play.expect(notice).toExist()
        yield* play.expect(createForm).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.reply(1, loaded(full))
        yield* play.expect(createTrigger).toBeAbsent()
        yield* play.expect(notice).toBeAbsent()
        expect(reads.writes()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it.each([
  {
    outcome: TeamCreateResult.Denied(),
    message:
      "You do not have permission to create a team in this organization.",
    rechecks: true
  },
  {
    outcome: TeamCreateResult.Unavailable(),
    message: "Could not create the team. Try again.",
    rechecks: false
  },
  {
    outcome: TeamCreateResult.LimitReached(),
    message: "You have reached the team limit for this organization.",
    rechecks: true
  }
])(
  "keeps the draft after $outcome._tag without submitting it again",
  ({ outcome, message, rechecks }) => {
    const reads = catalogueHarness()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationTeams, north)
          yield* reads.reply(0, loaded({ ...north, teams: [] }, true))
          yield* play.expect(createTrigger).toExist()
          yield* play.click(createTrigger)
          yield* play.type(teamName, "  Draft team  ")
          yield* play.submit(createForm)
          yield* play.submit(createForm)
          expect(reads.writes()).toStrictEqual([
            { ...north, name: "Draft team" }
          ])
          yield* reads.writeReply(0, outcome)
          yield* play.expect(alert).toHaveText(message)
          yield* play.expect(teamName).toHaveValue("  Draft team  ")
          expect(reads.ids()).toStrictEqual(
            rechecks ? ["north", "north"] : ["north"]
          )
          if (rechecks) {
            yield* reads.reply(1, loaded({ ...north, teams: [] }))
            yield* play.submit(createForm)
            yield* play.expect(teamName).toHaveValue("  Draft team  ")
          }
          yield* play.click(cancel)
          yield* play.expect(teamName).toBeAbsent()
          expect(reads.writes()).toStrictEqual([
            { ...north, name: "Draft team" }
          ])
        })
      ).pipe(Effect.provide(reads.layer))
    )
  }
)
