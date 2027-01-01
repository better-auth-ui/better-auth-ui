import { Deferred, Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  InvitationResult,
  OrganizationInvitations,
  OrganizationMembers,
  OrganizationPeople,
  PeopleResult,
  organizationPeopleCommandsLayer
} from "./components/auth/organization"
import type {
  OrganizationMemberPageRequest,
  OrganizationPeopleSnapshot
} from "./components/auth/organization/people-commands"

const props = { organizationId: "north", pageSize: 2 }
const member = (name: string, role = "member") => ({
  id: name,
  name,
  email: `${name.toLowerCase()}@example.test`,
  role
})
const invitation = {
  id: "guest",
  email: "guest@example.test",
  role: "member",
  status: "pending",
  createdAt: "2026-01-01T00:00:00.000Z"
}
const loaded = (
  offset: number,
  total: number,
  members: OrganizationPeopleSnapshot["members"],
  fields: Partial<OrganizationPeopleSnapshot> = {}
) =>
  PeopleResult.Loaded({
    snapshot: Redacted.make({
      organizationId: props.organizationId,
      memberPage: { limit: 2, offset, total },
      members,
      invitations: [],
      canInvite: false,
      ...fields
    })
  })

const button = (name: string) =>
  HtmlLocator.role("button", { name: new RegExp(`^${name}$`, "u") })
const memberRegion = HtmlLocator.role("region", { name: "Members" })
const previous = Locator.inside(memberRegion, button("Previous page"))
const next = Locator.inside(memberRegion, button("Next page"))
const first = Locator.inside(memberRegion, button("First page"))
const last = Locator.inside(memberRegion, button("Last page"))
const pageSize = Locator.inside(
  memberRegion,
  HtmlLocator.role("button", { name: /^(Rows per page|Filas por página):/u })
)
const role = button("Role")
const roleFilter = HtmlLocator.label("Filter by role")
const retry = button("Try again")
const members = HtmlLocator.role("region", { name: "Members" })
const invitations = HtmlLocator.role("region", { name: "Invitations" })
const invite = button("Invite member")
const email = HtmlLocator.label("Email", { exact: true })
const visible = Locator.text

const fixture = () => {
  const reads: {
    organizationId: string
    memberPage: OrganizationMemberPageRequest | undefined
    reply: Deferred.Deferred<typeof PeopleResult.Type>
  }[] = []
  return {
    layer: Layer.merge(
      TestHost.layer(),
      organizationPeopleCommandsLayer({
        read: ({ organizationId, memberPage }) =>
          Effect.gen(function* () {
            const reply = yield* Deferred.make<typeof PeopleResult.Type>()
            reads.push({ organizationId, memberPage, reply })
            return yield* Deferred.await(reply)
          }),
        invite: ({ organizationId, email: submittedEmail }) =>
          Effect.succeed(
            InvitationResult.Created({
              receipt: Redacted.make({
                organizationId,
                invitation: {
                  ...invitation,
                  email: Redacted.value(submittedEmail)
                }
              })
            })
          )
      })
    ),
    requests: () =>
      reads.map(({ organizationId, memberPage }) => ({
        organizationId,
        memberPage
      })),
    finish: (index: number, result: typeof PeopleResult.Type) => {
      const read = reads[index]
      if (read === undefined) throw new Error(`Expected People read ${index}`)
      return Deferred.succeed(read.reply, result)
    }
  }
}
const request = (
  offset: number,
  fields: Partial<OrganizationMemberPageRequest> = {}
) => ({
  organizationId: props.organizationId,
  memberPage: { limit: 2, offset, ...fields }
})

it("reveals an exact paged identity from its disclosure without another People read", () => {
  const people = fixture()
  const identity = {
    ...member("North Division Research and Regional Operations Coordinator"),
    email:
      "north-international-research-and-regional-operations-coordinator@example.test"
  }
  const trigger = button(`View member identity: ${identity.name}`)
  const details = HtmlLocator.role("dialog", { name: "Member identity" })
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationMembers, props)
        yield* people.finish(0, loaded(0, 1, [identity]))
        yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false")
        yield* play.click(trigger)
        yield* play
          .expect(Locator.inside(details, visible(identity.name)))
          .toExist()
        yield* play
          .expect(Locator.inside(details, visible(identity.email)))
          .toExist()
        yield* play.click(button("Close identity"))
        yield* play.expect(details).toBeAbsent()
        yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false")
        yield* play.expect(visible("1–1 of 1")).toExist()
        expect(people.requests()).toStrictEqual([request(0)])
      })
    ).pipe(Effect.provide(people.layer))
  )
})

it("shows the member table before the initial page arrives without enabling controls or changing the invitation roster", () => {
  const people = fixture()
  const table = HtmlLocator.role("table", { name: /^Members$/u })
  const pager = HtmlLocator.role("navigation", { name: "Member pages" })
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationPeople, props)
        expect(people.requests()).toStrictEqual([request(0)])
        yield* play.expect(members).toHaveAttribute("aria-busy", "true")
        yield* play.expect(Locator.inside(members, table)).toExist()
        for (const name of ["Member", "Role"]) {
          yield* play
            .expect(
              Locator.inside(table, HtmlLocator.role("columnheader", { name }))
            )
            .toExist()
        }
        yield* play
          .expect(Locator.inside(members, roleFilter))
          .toBeDisabled(true)
        yield* play.expect(Locator.inside(members, role)).toBeAbsent()
        yield* play.expect(button("Columns")).toBeAbsent()
        yield* play.expect(pager).toBeAbsent()
        yield* play
          .expect(Locator.inside(invitations, HtmlLocator.role("table")))
          .toBeAbsent()
        yield* people.finish(0, loaded(0, 5, [member("Ada"), member("Ben")]))
        yield* play
          .expect(Locator.inside(members, roleFilter))
          .toBeDisabled(false)
        yield* play.expect(Locator.inside(members, role)).toBeDisabled(false)
        yield* play.expect(pager).toExist()
        yield* play.expect(Locator.inside(table, visible("Ada"))).toExist()
        yield* play
          .expect(Locator.inside(table, visible("1–2 of 5")))
          .toBeAbsent()
        yield* play.expect(Locator.inside(pager, visible("1–2 of 5"))).toExist()
        expect(people.requests()).toStrictEqual([request(0)])
      })
    ).pipe(Effect.provide(people.layer))
  )
})

it("pages members only, keeps drafts and receipts through delayed reads, and retries and clamps the failed window", () => {
  const people = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationPeople, props)
        expect(people.requests()).toStrictEqual([request(0)])
        yield* people.finish(
          0,
          loaded(0, 5, [member("Ada"), member("Ben")], { canInvite: true })
        )
        yield* play.expect(visible("1–2 of 5")).toExist()
        yield* play.expect(previous).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(next).toBeDisabled(false)
        yield* play.expect(button("Member")).toBeAbsent()
        yield* play.expect(HtmlLocator.label("Search members")).toBeAbsent()
        yield* play.expect(HtmlLocator.label("Search invitations")).toExist()
        yield* play.click(next)
        expect(people.requests()).toStrictEqual([request(0), request(2)])
        yield* play.expect(members).toHaveAttribute("aria-busy", "true")
        yield* play.expect(visible("Ada")).toExist()
        yield* play.expect(visible("1–2 of 5")).toExist()
        yield* play.click(Locator.inside(members, invite))
        yield* play.type(email, invitation.email)
        yield* play.submit(HtmlLocator.role("form", { name: "Invite member" }))
        yield* play
          .expect(Locator.inside(invitations, visible(invitation.email)))
          .toExist()
        yield* people.finish(1, PeopleResult.Unavailable())
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Could not load organization people.")
        yield* play.expect(visible("Ada")).toExist()
        yield* play.click(retry)
        expect(people.requests()).toStrictEqual([
          request(0),
          request(2),
          request(2)
        ])
        yield* people.finish(
          2,
          loaded(2, 5, [member("Cal"), member("Dia")], { canInvite: true })
        )
        yield* play.expect(visible("3–4 of 5")).toExist()
        yield* play.expect(visible("Ada")).toBeAbsent()
        yield* play
          .expect(Locator.inside(invitations, visible(invitation.email)))
          .toExist()
        yield* play.click(next)
        yield* play.click(Locator.inside(members, invite))
        yield* play.type(email, "draft@example.test")
        yield* people.finish(
          3,
          loaded(4, 5, [member("Eve")], { canInvite: true })
        )
        yield* play.expect(email).toHaveValue("draft@example.test")
        yield* play.click(button("Cancel"))
        yield* play.expect(visible("5–5 of 5")).toExist()
        yield* play.expect(next).toHaveAttribute("aria-disabled", "true")
        yield* play.click(previous)
        yield* people.finish(4, loaded(2, 1, [], { canInvite: true }))
        expect(people.requests()).toStrictEqual([
          request(0),
          request(2),
          request(2),
          request(4),
          request(2),
          request(0)
        ])
        yield* play.expect(visible("Eve")).toExist()
        yield* people.finish(
          5,
          loaded(0, 1, [member("Ada")], {
            canInvite: true,
            capacity: { membershipFull: true }
          })
        )
        yield* play.expect(visible("1–1 of 1")).toExist()
        yield* play.expect(previous).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(next).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(Locator.inside(members, invite)).toBeDisabled()
        yield* play.expect(Locator.inside(invitations, invite)).toBeAbsent()
      }).pipe(Effect.provide(people.layer))
    )
  )
})

it("jumps directly to a boundary, clamps a shrinking roster, and changes size without losing role, sort, or the invitation draft", () => {
  const people = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationMembers, {
          ...props,
          localization: {
            rowsPerPage: "Filas por página",
            pageOf: "Página {{page}} de {{pages}}"
          }
        })
        const scope = { canInvite: true }
        yield* people.finish(
          0,
          loaded(0, 7, [member("Ada"), member("Ben")], scope)
        )
        yield* play.expect(first).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(last).toBeDisabled(false)
        yield* play.expect(visible("Página 1 de 4")).toExist()
        yield* play.expect(pageSize).toHaveText("Filas por página: 2")
        yield* play.click(role)
        yield* play.click(Locator.inside(members, roleFilter))
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "Member" }))
        const query = { role: "member", sortDirection: "asc" } as const
        yield* people.finish(
          2,
          loaded(0, 7, [member("Ada"), member("Ben")], scope)
        )
        yield* play.click(last)
        yield* play.expect(first).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(last).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(pageSize).toHaveAttribute("aria-disabled", "true")
        yield* play.click(pageSize)
        yield* play
          .expect(HtmlLocator.role("menuitemradio", { name: "50" }))
          .toBeAbsent()
        yield* play.expect(pageSize).toHaveText("Filas por página: 2")
        yield* play.expect(visible("1–2 of 7")).toExist()
        yield* people.finish(3, loaded(6, 5, [], scope))
        yield* play.expect(visible("1–2 of 7")).toExist()
        yield* people.finish(4, loaded(4, 5, [member("Eve")], scope))
        yield* play.expect(visible("5–5 of 5")).toExist()
        yield* play.expect(last).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(first).toBeDisabled(false)
        yield* play.click(first)
        yield* people.finish(
          5,
          loaded(0, 5, [member("Ada"), member("Ben")], scope)
        )
        yield* play.click(last)
        yield* people.finish(6, loaded(4, 5, [member("Eve")], scope))
        yield* play.click(pageSize)
        yield* play
          .expect(HtmlLocator.role("menuitemradio", { name: /^3$/u }))
          .toBeAbsent()
        yield* play.click(HtmlLocator.role("menuitemradio", { name: /^2$/u }))
        yield* play.click(pageSize)
        yield* play.click(HtmlLocator.role("menuitemradio", { name: /^10$/u }))
        yield* play.expect(pageSize).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(visible("5–5 of 5")).toExist()
        yield* play.click(invite)
        yield* play.type(email, "draft@example.test")
        yield* people.finish(
          7,
          loaded(0, 5, [member("Ada")], {
            ...scope,
            memberPage: { limit: 10, offset: 0, total: 5 }
          })
        )
        yield* play.expect(email).toHaveValue("draft@example.test")
        yield* play.click(button("Cancel"))
        yield* play.expect(visible("1–5 of 5")).toExist()
        yield* play.expect(pageSize).toHaveText("Filas por página: 10")
        yield* play.expect(first).toHaveAttribute("aria-disabled", "true")
        yield* play.expect(last).toHaveAttribute("aria-disabled", "true")
        expect(people.requests()).toStrictEqual([
          request(0),
          request(0, { sortDirection: "asc" }),
          request(0, query),
          request(6, query),
          request(4, query),
          request(0, query),
          request(4, query),
          request(0, { ...query, limit: 10 })
        ])
      }).pipe(Effect.provide(people.layer))
    )
  )
})

it("toggles only the Role column without reading, moving the page, or clearing its role filter", () => {
  const people = fixture()
  const columns = button("Columns")
  const roleItem = HtmlLocator.role("menuitemcheckbox", { name: "Role" })
  const roleHeader = HtmlLocator.role("columnheader", { name: "Role" })
  const userHeader = HtmlLocator.role("columnheader", { name: "Member" })
  const filter = Locator.inside(members, roleFilter)
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationPeople, props)
        yield* people.finish(0, loaded(0, 5, [member("Ada"), member("Ben")]))
        yield* play.click(filter)
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "Member" }))
        yield* people.finish(1, loaded(0, 4, [member("Ada"), member("Ben")]))
        yield* play.click(next)
        yield* people.finish(
          2,
          loaded(2, 4, [member("Cal"), member("Dia")], { canInvite: true })
        )
        yield* play.expect(columns).toExist()
        yield* play.click(Locator.inside(members, columns))
        yield* play.expect(roleItem).toHaveAttribute("aria-checked", "true")
        yield* play
          .expect(HtmlLocator.role("menuitemcheckbox", { name: "Member" }))
          .toBeAbsent()
        yield* play.click(roleItem)
        yield* play.expect(Locator.inside(members, roleHeader)).toBeAbsent()
        yield* play.expect(Locator.inside(members, userHeader)).toExist()
        yield* play.expect(Locator.inside(members, visible("Cal"))).toExist()
        yield* play.expect(visible("3–4 of 4")).toExist()
        yield* play.expect(filter).toHaveAttribute("value", "member")
        expect(people.requests()).toStrictEqual([
          request(0),
          request(0, { role: "member" }),
          request(2, { role: "member" })
        ])
        yield* play.click(previous)
        yield* play.click(Locator.inside(members, invite))
        yield* play.type(email, invitation.email)
        yield* people.finish(
          3,
          loaded(0, 4, [member("Ada"), member("Ben")], { canInvite: true })
        )
        yield* play.expect(email).toHaveValue(invitation.email)
        yield* play.click(button("Cancel"))
        yield* play.expect(visible("1–2 of 4")).toExist()
        yield* play.expect(Locator.inside(members, roleHeader)).toBeAbsent()
        yield* play.click(Locator.inside(members, columns))
        yield* play.expect(roleItem).toHaveAttribute("aria-checked", "false")
        yield* play.click(roleItem)
        yield* play.expect(Locator.inside(members, roleHeader)).toExist()
        yield* play.expect(Locator.inside(invitations, columns)).toExist()
        expect(people.requests()).toStrictEqual([
          request(0),
          request(0, { role: "member" }),
          request(2, { role: "member" }),
          request(0, { role: "member" })
        ])
      })
    ).pipe(Effect.provide(people.layer))
  )
})

it("keeps the generic loading state for unpaged members", () => {
  const people = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationMembers, {
          organizationId: props.organizationId
        })
        expect(people.requests()).toStrictEqual([
          { organizationId: props.organizationId, memberPage: undefined }
        ])
        yield* play
          .expect(Locator.inside(members, visible("Loading members…")))
          .toExist()
        yield* play
          .expect(Locator.inside(members, HtmlLocator.role("table")))
          .toBeAbsent()
        yield* play.expect(Locator.inside(members, roleFilter)).toBeAbsent()
      })
    ).pipe(Effect.provide(people.layer))
  )
})

it("keeps standalone invitations on their unpaged read and client-side controls", () => {
  const people = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationInvitations, {
          organizationId: props.organizationId
        })
        expect(people.requests()).toStrictEqual([
          { organizationId: props.organizationId, memberPage: undefined }
        ])
        yield* people.finish(
          0,
          PeopleResult.Loaded({
            snapshot: Redacted.make({
              organizationId: props.organizationId,
              members: [],
              invitations: [invitation],
              canInvite: false
            })
          })
        )
        yield* play.expect(next).toBeAbsent()
        yield* play.expect(first).toBeAbsent()
        yield* play.expect(last).toBeAbsent()
        yield* play.expect(pageSize).toBeAbsent()
        yield* play.expect(invite).toBeAbsent()
        yield* play.expect(visible(invitation.email)).toExist()
        yield* play.type(HtmlLocator.label("Search invitations"), "unmatched")
        yield* play.expect(visible(invitation.email)).toBeAbsent()
        yield* play.expect(visible("No matching invitations.")).toExist()
        expect(people.requests()).toHaveLength(1)
      }).pipe(Effect.provide(people.layer))
    )
  )
})

it("resets offset on role controls and ignores obsolete windows and obsolete errors", () => {
  const people = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationMembers, props)
        yield* people.finish(0, loaded(0, 5, [member("Ada"), member("Ben")]))
        yield* play.click(next)
        yield* people.finish(1, loaded(2, 5, [member("Cal"), member("Dia")]))
        yield* play.click(role)
        yield* play.click(Locator.inside(members, roleFilter))
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "Owner" }))
        expect(people.requests()).toStrictEqual([
          request(0),
          request(2),
          request(0, { sortDirection: "asc" }),
          request(0, { sortDirection: "asc", role: "owner" })
        ])
        yield* play.expect(visible("Cal")).toExist()
        yield* people.finish(3, loaded(0, 0, []))
        yield* play
          .expect(HtmlLocator.role("navigation", { name: "Member pages" }))
          .toBeAbsent()
        yield* play.expect(visible("No matching members.")).toExist()
        yield* people.finish(
          2,
          loaded(0, 2, [member("Wrong"), member("Obsolete")])
        )
        yield* play.expect(visible("Wrong")).toBeAbsent()
        yield* play.click(role)
        yield* play.click(Locator.inside(members, roleFilter))
        yield* play.click(HtmlLocator.role("menuitemradio", { name: "All" }))
        expect(people.requests().slice(4)).toStrictEqual([
          request(0, { sortDirection: "desc", role: "owner" }),
          request(0, { sortDirection: "desc" })
        ])
        yield* people.finish(4, PeopleResult.Unavailable())
        yield* play.expect(HtmlLocator.role("alert")).toBeAbsent()
        yield* people.finish(
          5,
          loaded(0, 3, [member("Owner", "owner"), member("Member")])
        )
        yield* play.expect(visible("1–2 of 3")).toExist()
        yield* play.expect(visible("Owner")).toExist()
        yield* play.click(role)
        expect(people.requests().slice(6)).toStrictEqual([request(0)])
        yield* people.finish(
          6,
          loaded(0, 3, [member("Owner", "owner"), member("Member")])
        )
        yield* play.click(next)
        yield* people.finish(7, PeopleResult.Forbidden())
        yield* play.expect(visible("Owner")).toBeAbsent()
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("You do not have permission to view organization people.")
      }).pipe(Effect.provide(people.layer))
    )
  )
})
