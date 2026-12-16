import { Deferred, Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { TeamSwitcher, TeamSwitcherEvent } from "./team-switcher"
import {
  ReadOrganizationUserTeams,
  UserTeamsResult
} from "./team-switcher-commands"

const north = { organizationId: "opened-north", teamId: null }
const south = { organizationId: "opened-south", teamId: null }
const design = { id: "team-design", name: "Design studio" }
const result = (organizationId: string, teams: readonly (typeof design)[]) =>
  UserTeamsResult.Loaded({ snapshot: Redacted.make({ organizationId, teams }) })
const trigger = (name: string) =>
  HtmlLocator.role("button", { name: `Switch team: ${name}` })
const option = (name: string) => HtmlLocator.role("menuitemradio", { name })
const requestsForTest = () => {
  const requests: {
    organizationId: string
    response: Deferred.Deferred<typeof UserTeamsResult.Type>
  }[] = []
  return {
    layer: Layer.merge(
      TestHost.layer(),
      ReadOrganizationUserTeams.toLayer(({ organizationId }) =>
        Effect.gen(function* () {
          const response = yield* Deferred.make<typeof UserTeamsResult.Type>()
          requests.push({ organizationId, response })
          return yield* Deferred.await(response)
        })
      )
    ),
    ids: () => requests.map(({ organizationId }) => organizationId),
    settle: (index: number, response: typeof UserTeamsResult.Type) => {
      const request = requests[index]
      if (!request) throw new Error(`Expected user teams read ${index}`)
      return Deferred.succeed(request.response, response)
    }
  }
}

it("emits scoped controlled selection and clear without mutating its value or requesting teams again", () => {
  const reads = requestsForTest()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TeamSwitcher, north)
        expect(reads.ids()).toStrictEqual([north.organizationId])
        yield* play.expect(trigger("Loading teams…")).toBeDisabled()
        yield* reads.settle(0, result(north.organizationId, [design]))
        yield* play.click(trigger("Select team"))
        yield* play
          .expect(option("All teams"))
          .toHaveAttribute("aria-checked", "true")
        yield* play.click(option(design.name))
        yield* play.expect(trigger("Select team")).toExist()
        expect(play.root.emitted).toStrictEqual([
          TeamSwitcherEvent.SelectionChanged({
            organizationId: north.organizationId,
            teamId: design.id
          })
        ])
        play.root.setProps({ ...north, teamId: design.id })
        yield* TestHost.settle
        yield* play.click(trigger(design.name))
        yield* play
          .expect(option(design.name))
          .toHaveAttribute("aria-checked", "true")
        yield* play.click(option("All teams"))
        yield* play.expect(trigger(design.name)).toExist()
        expect(play.root.emitted).toStrictEqual([
          TeamSwitcherEvent.SelectionChanged({
            organizationId: north.organizationId,
            teamId: design.id
          }),
          TeamSwitcherEvent.SelectionChanged({
            organizationId: north.organizationId,
            teamId: null
          })
        ])
        expect(reads.ids()).toStrictEqual([north.organizationId])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("hides stale names on an opened-organization change and treats mismatched data as retryable", () => {
  const reads = requestsForTest()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TeamSwitcher, {
          ...north,
          teamId: design.id
        })
        yield* reads.settle(0, result(north.organizationId, [design]))
        yield* play.click(trigger(design.name))
        yield* play.expect(option(design.name)).toExist()
        play.root.setProps({ ...south, teamId: design.id, allowClear: false })
        yield* TestHost.settle
        yield* play.expect(trigger("Loading teams…")).toBeDisabled()
        yield* play.expect(option(design.name)).toBeAbsent()
        yield* play.expect(trigger(design.name)).toBeAbsent()
        yield* reads.settle(1, result(north.organizationId, [design]))
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Could not load teams.")
        yield* play.click(HtmlLocator.role("button", { name: "Try again" }))
        yield* reads.settle(2, result(south.organizationId, []))
        yield* play.click(trigger("Select team"))
        yield* play.expect(Locator.text("No teams")).toExist()
        yield* play.expect(option("All teams")).toBeAbsent()
        expect(play.root.emitted).toStrictEqual([])
        expect(reads.ids()).toStrictEqual([
          north.organizationId,
          south.organizationId,
          south.organizationId
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("ignores an old pending result after switching to a signed-out organization scope", () => {
  const reads = requestsForTest()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TeamSwitcher, north)
        play.root.setProps(south)
        yield* TestHost.settle
        yield* reads.settle(1, UserTeamsResult.SignedOut())
        yield* reads.settle(0, result(north.organizationId, [design]))
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Sign in to view your teams.")
        yield* play.expect(trigger("Select team")).toBeDisabled()
        yield* play.expect(option(design.name)).toBeAbsent()
        expect(reads.ids()).toStrictEqual([
          north.organizationId,
          south.organizationId
        ])
        expect(play.root.emitted).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})
