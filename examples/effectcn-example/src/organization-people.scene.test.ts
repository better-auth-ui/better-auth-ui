import { Effect, Layer, Redacted, Ref } from "effect"
import { Menu, MenuEvents } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  LifecycleActionResult,
  RunOrganizationLifecycleAction
} from "./components/auth/organization/lifecycle-commands"
import type { OrganizationInvitationRole } from "./components/auth/organization/people-commands"
import {
  CreateOrganizationInvitation,
  InvitationResult,
  InviteMemberDialog,
  InviteMemberDialogEvent,
  OrganizationInvitations,
  OrganizationMembers,
  OrganizationPeople,
  PeopleResult,
  organizationPeopleCommandsLayer
} from "./components/auth/organization"

const props = { organizationId: "north" }
const invitation = {
  id: "invite-1",
  email: "guest@example.test",
  role: "member",
  status: "pending",
  createdAt: "2026-01-01T00:00:00.000Z"
}
const snapshot = {
  ...props,
  members: [
    {
      id: "owner",
      name: "Zoe Owner",
      email: "zoe@example.test",
      role: "owner"
    },
    {
      id: "member",
      name: "Ada Member",
      email: "ada@example.test",
      role: "member"
    }
  ],
  invitations: [
    invitation,
    {
      ...invitation,
      id: "invite-2",
      email: "admin@example.test",
      role: "admin",
      status: "accepted"
    }
  ],
  canInvite: false
}
const button = (name: string) => HtmlLocator.role("button", { name })
const status = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")
const email = HtmlLocator.label("Email", { exact: true })
const form = HtmlLocator.role("form", { name: "Invite member" })
const role = HtmlLocator.label("Role", { exact: true })
const explicitRoles = ["owner", "admin", "member"] as const
const load = (
  value: typeof snapshot & {
    capacity?: { membershipFull?: boolean; invitationLimitReached?: boolean }
    assignableRoles?: readonly OrganizationInvitationRole[]
  }
) => PeopleResult.Loaded({ snapshot: Redacted.make(value) })
const receipt = Redacted.make({ ...props, invitation })
const unexpectedInvite = () => Effect.die("Unexpected invitation")

it("standalone members emits only a confirmed leave for the opened organization", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const requests: { organizationId: string; action: string }[] = []
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationMembers, props)
          const name = "Leave organization"
          const confirmation = HtmlLocator.role("form", { name })
          yield* play.click(button(name))
          yield* play.submit(confirmation)
          yield* play
            .expect(alert)
            .toHaveText(
              "Could not complete this organization action. Try again."
            )
          expect(play.root.emitted).toStrictEqual([])
          yield* play.submit(confirmation)
          expect(play.root.emitted).toStrictEqual([
            { _tag: "Completed", ...props, action: "leave" }
          ])
          expect(requests).toStrictEqual([
            { ...props, action: "leave" },
            { ...props, action: "leave" }
          ])
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              TestHost.layer(),
              organizationPeopleCommandsLayer({
                read: () =>
                  Effect.succeed(
                    PeopleResult.Loaded({
                      snapshot: Redacted.make({
                        ...snapshot,
                        viewerMembership: { id: "member", canLeave: true }
                      })
                    })
                  ),
                invite: unexpectedInvite
              }),
              RunOrganizationLifecycleAction.toLayer((request) =>
                Effect.sync(() => {
                  requests.push(request)
                  return LifecycleActionResult.Confirmed({
                    receipt: {
                      organizationId: request.organizationId,
                      action: requests.length === 1 ? "delete" : "leave"
                    }
                  })
                })
              )
            )
          )
        )
      })
    )
  ))

it("reads only the opened organization, rejects a mismatched response, and shows read-only rosters", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const calls = yield* Ref.make<readonly string[]>([])
        yield* Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationPeople, props)
          yield* play
            .expect(alert)
            .toHaveText("Could not load organization people.")
          yield* play.click(button("Try again"))
          yield* play
            .expect(HtmlLocator.role("table", { name: "Members" }))
            .toExist()
          yield* play
            .expect(HtmlLocator.role("table", { name: "Invitations" }))
            .toExist()
          yield* play.expect(Locator.text("Ada Member")).toExist()
          yield* play.expect(Locator.text(invitation.email)).toExist()
          yield* play.expect(button("Invite member")).toBeAbsent()
          expect(yield* Ref.get(calls)).toStrictEqual(["north", "north"])
        }).pipe(
          Effect.provide(
            Layer.merge(
              TestHost.layer(),
              organizationPeopleCommandsLayer({
                read: ({ organizationId }) =>
                  Effect.gen(function* () {
                    const previous = yield* Ref.getAndUpdate(calls, (ids) => [
                      ...ids,
                      organizationId
                    ])

                    return load(
                      previous.length === 0
                        ? { ...snapshot, organizationId: "south" }
                        : { ...snapshot, assignableRoles: explicitRoles }
                    )
                  }),
                invite: unexpectedInvite
              })
            )
          )
        )
      })
    )
  ))

it("uses the public pageOf template independently in both rosters and their composition", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const localized = {
          ...props,
          localization: { pageOf: "Total {{pages}} · Current {{page}}" }
        }
        const memberLabel = Locator.text("Total 2 · Current 1")
        const invitationLabel = Locator.text("Total 1 · Current 1")
        const members = yield* HtmlPlay.make(OrganizationMembers, localized)
        yield* members.expect(memberLabel).toExist()
        yield* members.click(button("Next page"))
        yield* members.expect(Locator.text("Total 2 · Current 2")).toExist()
        const invitations = yield* HtmlPlay.make(
          OrganizationInvitations,
          localized
        )
        yield* invitations.expect(invitationLabel).toExist()
        const people = yield* HtmlPlay.make(OrganizationPeople, localized)
        yield* people
          .expect(
            Locator.inside(
              HtmlLocator.role("navigation", { name: "Member pages" }),
              memberLabel
            )
          )
          .toExist()
        yield* people
          .expect(
            Locator.inside(
              HtmlLocator.role("navigation", { name: "Invitation pages" }),
              invitationLabel
            )
          )
          .toExist()
        expect(people.root.all(Locator.text("Page 1 of 1"))).toHaveLength(0)
      }).pipe(
        Effect.provide(
          Layer.merge(
            TestHost.layer(),
            organizationPeopleCommandsLayer({
              read: () =>
                Effect.succeed(
                  load({
                    ...snapshot,
                    members: Array.from({ length: 11 }, (_, index) => ({
                      id: String(index),
                      name: `Member ${index}`,
                      email: `member-${index}@example.test`,
                      role: "member"
                    }))
                  })
                ),
              invite: unexpectedInvite
            })
          )
        )
      )
    )
  ))

it("supports standalone rosters with search, role and status filters, and sorting", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const membersPlay = yield* HtmlPlay.make(OrganizationMembers, props)
        yield* membersPlay
          .expect(HtmlLocator.role("columnheader", { name: "Member" }))
          .toHaveAttribute("aria-sort", "none")
        yield* membersPlay.click(button("Member"))
        yield* membersPlay
          .expect(HtmlLocator.role("columnheader", { name: "Member" }))
          .toHaveAttribute("aria-sort", "ascending")
        yield* membersPlay.click(button("Member"))
        yield* membersPlay
          .expect(HtmlLocator.role("columnheader", { name: "Member" }))
          .toHaveAttribute("aria-sort", "descending")
        yield* membersPlay
          .expect(HtmlLocator.role("navigation", { name: "Member pages" }))
          .toExist()
        yield* membersPlay.type(HtmlLocator.label("Search members"), "zoe@")
        yield* membersPlay.expect(Locator.text("Ada Member")).toBeAbsent()
        yield* membersPlay.expect(Locator.text("Zoe Owner")).toExist()
        yield* membersPlay.click(HtmlLocator.label("Filter by role"))
        yield* membersPlay.click(
          HtmlLocator.role("menuitemradio", { name: "Member (0)" })
        )
        yield* membersPlay
          .expect(Locator.text("No matching members."))
          .toExist()

        const invitationsPlay = yield* HtmlPlay.make(
          OrganizationInvitations,
          props
        )
        yield* invitationsPlay.click(HtmlLocator.label("Filter by status"))
        yield* invitationsPlay.click(
          HtmlLocator.role("menuitemradio", { name: "Pending (1)" })
        )
        yield* invitationsPlay.expect(Locator.text(invitation.email)).toExist()
        yield* invitationsPlay
          .expect(Locator.text("admin@example.test"))
          .toBeAbsent()
        yield* invitationsPlay.type(
          HtmlLocator.label("Search invitations"),
          "unknown"
        )
        yield* invitationsPlay
          .expect(Locator.text(invitation.email))
          .toBeAbsent()
        expect(
          invitationsPlay.root.all(Locator.text("No matching invitations."))
        ).toHaveLength(1)
      }).pipe(
        Effect.provide(
          Layer.merge(
            TestHost.layer(),
            organizationPeopleCommandsLayer({
              read: () => Effect.succeed(load(snapshot)),
              invite: unexpectedInvite
            })
          )
        )
      )
    )
  ))

it("validates a fixed-role invitation, preserves input on failure, and confirms only the matching organization", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, props)
        scene
          .click(button("Invite member"))
          .expect(role)
          .toBeAbsent()
          .submit(form)
          .expectExact()
          .expect(alert)
          .toHaveText("Enter a valid email address.")
          .type(email, ` ${invitation.email} `)
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email)
            })
          )
          .expect(button("Creating invitation…"))
          .toBeDisabled()
          .expect(button("Cancel"))
          .toBeDisabled()
          .expect(button("Close"))
          .toBeDisabled()
          .expect(email)
          .toHaveValue(` ${invitation.email} `)
          .resolve(CreateOrganizationInvitation, InvitationResult.Conflict())
          .expect(alert)
          .toHaveText(
            "This email already belongs to a member or has an invitation."
          )
          .expect(email)
          .toHaveValue(` ${invitation.email} `)
          .submit(form)
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({
              receipt: Redacted.make({ organizationId: "south", invitation })
            })
          )
          .expect(alert)
          .toHaveText("Could not create the invitation. Try again.")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .submit(form)
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({ receipt })
          )
          .emitted(InviteMemberDialogEvent.InvitationCreated({ receipt }))
          .expect(form)
          .toBeAbsent()
          .expect(status)
          .toHaveText("Invitation created")
      })
    )
  ))

it.each([
  ["legacy", undefined, false, false],
  ["membership only", { membershipFull: true }, true, false],
  ["invitation only", { invitationLimitReached: true }, false, true],
  [
    "both clear",
    { membershipFull: false, invitationLimitReached: false },
    false,
    false
  ],
  [
    "both reached",
    { membershipFull: true, invitationLimitReached: true },
    true,
    true
  ]
] as const)(
  "preserves independent roster controls: %s",
  (_, capacity, membersDisabled, invitationsDisabled) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const members = yield* HtmlPlay.make(OrganizationMembers, props)
          const invitations = yield* HtmlPlay.make(
            OrganizationInvitations,
            props
          )
          const trigger = button("Invite member")
          expect(members.root.all(trigger)).toHaveLength(1)
          expect(invitations.root.all(trigger)).toHaveLength(1)
          if (membersDisabled) {
            yield* members.expect(trigger).toBeDisabled()
          } else {
            yield* members.click(trigger)
            yield* members.expect(form).toExist()
          }
          if (invitationsDisabled) {
            yield* invitations.expect(trigger).toBeDisabled()
          } else {
            yield* invitations.click(trigger)
            yield* invitations.expect(form).toExist()
          }
        }).pipe(
          Effect.provide(
            Layer.merge(
              TestHost.layer(),
              organizationPeopleCommandsLayer({
                read: () =>
                  Effect.succeed(
                    load({
                      ...snapshot,
                      canInvite: true,
                      ...(capacity && { capacity })
                    })
                  ),
                invite: unexpectedInvite
              })
            )
          )
        )
      )
    )
)

it("blocks submission when the opened organization's invitation hint changes, without clearing the draft", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, props)
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .props({ ...props, invitationLimitReached: true })
          .expect(alert)
          .toHaveText("This organization has reached its invitation limit.")
          .submit(form)
          .expectExact()
          .expect(email)
          .toHaveValue(invitation.email)
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .props(props)
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email)
            })
          )
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.InvitationLimitReached()
          )
          .expect(alert)
          .toHaveText("This organization has reached its invitation limit.")
          .expect(email)
          .toHaveValue(invitation.email)
          .type(email, "updated@example.test")
          .submit(form)
          .expectExact()
          .expect(alert)
          .toHaveText("This organization has reached its invitation limit.")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each([false, true])(
  "closes without sending an invitation (at cap: %s)",
  (invitationLimitReached) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(InviteMemberDialog, {
            ...props,
            invitationLimitReached
          })
          scene.click(button("Invite member")).type(email, invitation.email)
          if (invitationLimitReached) {
            scene
              .expect(alert)
              .toHaveText("This organization has reached its invitation limit.")
          }
          scene
            .expect(email)
            .toHaveValue(invitation.email)
            .click(button("Close"))
            .expectExact()
            .expect(form)
            .toBeAbsent()
            .expect(status)
            .toHaveText("")
          expect(scene.current.emitted).toStrictEqual([])
          scene.click(button("Invite member")).expect(email).toHaveValue("")
        })
      )
    )
)

it("sends only the chosen role and emits only a matching organization and role", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, {
          ...props,
          assignableRoles: explicitRoles
        })
        const request = CreateOrganizationInvitation.make({
          ...props,
          email: Redacted.make(invitation.email),
          selectedRole: "admin"
        })
        const adminInvitation = { ...invitation, role: "admin" }
        const matchingReceipt = Redacted.make({
          ...props,
          invitation: adminInvitation
        })
        scene
          .click(button("Invite member"))
          .expect(role)
          .toExist()
          .expect(role)
          .toHaveValue("member")
          .type(email, invitation.email)
          .change(role, { value: "admin" })
          .submit(form)
          .expectExact(request)
          .expect(role)
          .toBeDisabled()
          .resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
          .expectExact()
          .expect(alert)
          .toHaveText("You do not have permission to invite members.")
          .expect(email)
          .toHaveValue(invitation.email)
          .expect(role)
          .toHaveValue("admin")
        expect(scene.current.emitted).toStrictEqual([])
        for (const mismatched of [
          receipt,
          Redacted.make({
            organizationId: "south",
            invitation: adminInvitation
          })
        ]) {
          scene
            .submit(form)
            .expectExact(request)
            .resolve(
              CreateOrganizationInvitation,
              InvitationResult.Created({ receipt: mismatched })
            )
            .expectExact()
            .expect(alert)
            .toHaveText("Could not create the invitation. Try again.")
            .expect(email)
            .toHaveValue(invitation.email)
          expect(scene.current.emitted).toStrictEqual([])
        }
        scene
          .submit(form)
          .expectExact(request)
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({ receipt: matchingReceipt })
          )
          .emitted(
            InviteMemberDialogEvent.InvitationCreated({
              receipt: matchingReceipt
            })
          )
          .expect(form)
          .toBeAbsent()
      })
    )
  ))

it("blocks stale, empty and withdrawn role capabilities without defaulting the draft", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, {
          ...props,
          assignableRoles: explicitRoles
        })
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .change(role, { value: "admin" })
        for (const changed of [
          { ...props, assignableRoles: ["member"] as const },
          { ...props, assignableRoles: [] },
          props
        ]) {
          scene
            .props(changed)
            .expect(Locator.attr("type", "submit"))
            .toBeDisabled()
            .submit(form)
            .expectExact()
            .expect(email)
            .toHaveValue(invitation.email)
          expect(scene.current.emitted).toStrictEqual([])
        }
        scene
          .props({ ...props, assignableRoles: ["member"] })
          .change(role, { value: "member" })
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email),
              selectedRole: "member"
            })
          )
          .props({ organizationId: "south", assignableRoles: ["owner"] })
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({ receipt })
          )
          .expect(form)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .click(button("Invite member"))
          .expect(email)
          .toHaveValue("")
          .expect(role)
          .toHaveValue("owner")
      })
    )
  ))

it("does not send from an empty capability list or after a stale invitation-cap denial", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, {
          ...props,
          assignableRoles: []
        })
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .expect(role)
          .toBeDisabled()
          .expect(Locator.text("No invitation roles are available."))
          .toExist()
          .submit(form)
          .expectExact()
          .props({ ...props, assignableRoles: explicitRoles })
          .change(role, { value: "owner" })
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email),
              selectedRole: "owner"
            })
          )
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.InvitationLimitReached()
          )
          .expect(alert)
          .toHaveText("This organization has reached its invitation limit.")
          .expect(role)
          .toHaveValue("owner")
          .change(role, { value: "admin" })
          .type(email, "updated@example.test")
          .submit(form)
          .expectExact()
          .expect(alert)
          .toHaveText("This organization has reached its invitation limit.")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each([
  ["Members", OrganizationMembers],
  ["Invitations", OrganizationInvitations]
] as const)(
  "uses the opened People snapshot for %s invitation options",
  (_, roster) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play =
            roster === OrganizationMembers
              ? yield* HtmlPlay.make(OrganizationMembers, props)
              : yield* HtmlPlay.make(OrganizationInvitations, props)
          yield* play.click(button("Invite member"))
          yield* play.expect(role).toExist()
          const options = play.root.all(role)[0]?.children
          expect(
            options?.map((option) => option.attrs?.["value"])
          ).toStrictEqual(["", "admin", "member"])
        }).pipe(
          Effect.provide(
            Layer.merge(
              TestHost.layer(),
              organizationPeopleCommandsLayer({
                read: () =>
                  Effect.succeed(
                    load({
                      ...snapshot,
                      canInvite: true,
                      assignableRoles: ["admin", "member"]
                    })
                  ),
                invite: unexpectedInvite
              })
            )
          )
        )
      )
    )
)

it("uses standalone presentation labels without changing the fixed-member command", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, {
          ...props,
          roles: { member: "Colaborador" }
        })
        scene
          .click(button("Invite member"))
          .expect(Locator.text("Colaborador"))
          .toExist()
          .expect(HtmlLocator.role("combobox"))
          .toBeAbsent()
          .type(email, invitation.email)
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email)
            })
          )
          .resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
          .expect(alert)
          .toHaveText("You do not have permission to invite members.")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

const multipleRoles = {
  ...props,
  allowMultipleRoles: true,
  assignableRoles: explicitRoles
} as const
const roleMenu = HtmlLocator.role("button", { name: /^Role:/u })
const checkboxRole = (name: string) =>
  HtmlLocator.role("menuitemcheckbox", { name })

it("keeps one role checked, appends choices in toggle order, and enforces the exact receipt", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, multipleRoles)
        const request = CreateOrganizationInvitation.make({
          ...props,
          email: Redacted.make(invitation.email),
          selectedRoles: ["member", "admin"]
        })
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .expect(roleMenu)
          .toHaveText("Member")
          .childEmit(
            Menu,
            "invitation-role-menu",
            MenuEvents.RequestedOpen({
              reason: "list-navigation",
              triggerId: null
            })
          )
          .expect(checkboxRole("Member"))
          .toHaveAttribute("aria-disabled", "true")
          .childEmit(
            Menu,
            "invitation-role-menu",
            MenuEvents.Picked({ value: "member" })
          )
          .expect(roleMenu)
          .toHaveText("Member")
          .childEmit(
            Menu,
            "invitation-role-menu",
            MenuEvents.Picked({ value: "admin" })
          )
          .expect(checkboxRole("Admin"))
          .toHaveAttribute("aria-checked", "true")
          .expect(roleMenu)
          .toHaveText("Member, Admin")
          .submit(form)
          .expectExact(request)
          .expect(roleMenu)
          .toHaveAttribute("disabled", "")
          .resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
          .expect(alert)
          .toHaveText("You do not have permission to invite members.")
          .expect(email)
          .toHaveValue(invitation.email)
          .expect(roleMenu)
          .toHaveText("Member, Admin")
          .expectExact()
          .submit(form)
          .expectExact(request)
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({
              receipt: Redacted.make({
                ...props,
                invitation: { ...invitation, role: "admin,member" }
              })
            })
          )
          .expect(alert)
          .toHaveText("Could not create the invitation. Try again.")
        expect(scene.current.emitted).toStrictEqual([])
        const matching = Redacted.make({
          ...props,
          invitation: { ...invitation, role: "member,admin" }
        })
        scene
          .submit(form)
          .expectExact(request)
          .resolve(
            CreateOrganizationInvitation,
            InvitationResult.Created({ receipt: matching })
          )
          .emitted(
            InviteMemberDialogEvent.InvitationCreated({ receipt: matching })
          )
          .expect(form)
          .toBeAbsent()
      })
    )
  ))

it("does not downgrade an open multiple-role draft when capability changes", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, {
          ...multipleRoles,
          assignableRoles: ["owner", "admin"]
        })
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .expect(roleMenu)
          .toHaveText("Admin")
          .props({ ...multipleRoles, assignableRoles: ["owner"] })
          .expect(roleMenu)
          .toHaveText("Select roles")
          .submit(form)
          .expectExact()
          .props(props)
          .submit(form)
          .expectExact()
          .props({ ...props, assignableRoles: ["admin"] })
          .expect(email)
          .toHaveValue(invitation.email)
          .submit(form)
          .expectExact()
          .change(role, { value: "admin" })
          .submit(form)
          .expectExact(
            CreateOrganizationInvitation.make({
              ...props,
              email: Redacted.make(invitation.email),
              selectedRole: "admin"
            })
          )
          .resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
          .expect(alert)
          .toHaveText("You do not have permission to invite members.")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("does not carry an invitation draft across organization changes", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(InviteMemberDialog, props)
        scene
          .click(button("Invite member"))
          .type(email, invitation.email)
          .props({ organizationId: "south" })
          .expect(form)
          .toBeAbsent()
          .click(button("Invite member"))
          .expect(email)
          .toHaveValue("")
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
