import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  BulkMemberDialogEvent,
  BulkMemberPhase,
  bulkMemberOutcome,
  BulkRemoveMembers,
  emptyBulkMemberSelection,
  selectMemberRows,
  settleMemberRemovals
} from "./bulk-remove-members"
import {
  MemberRemovalRead,
  MemberRemovalResult,
  ReadMemberRemoval,
  RemoveOrganizationMember
} from "./member-removal-commands"
import { MemberRemovalEvent, RemoveMemberDialog } from "./remove-member-dialog"

const target = { organizationId: "opened", memberId: "target" }
const props = {
  ...target,
  memberName: "Synthetic Person",
  memberEmail: "person@example.test",
  memberRole: "member",
  roles: { member: "Contributor" }
}
const capability = { ...target, canRemove: true }
const granted = MemberRemovalRead.Loaded({ capability })
const receipt = { ...target, action: "remove" } as const
const open = HtmlLocator.role("button", { name: "Remove member" })
const dialog = HtmlLocator.role("alertdialog", { name: "Remove member" })
const confirm = Locator.inside(dialog, open)
const cancel = HtmlLocator.role("button", { name: "Cancel" })
const alert = HtmlLocator.role("alert")

it.each([
  MemberRemovalRead.Denied(),
  MemberRemovalRead.Loaded({ capability: { ...capability, canRemove: false } }),
  MemberRemovalRead.Loaded({
    capability: { ...capability, organizationId: "different" }
  })
])("does not expose removal without a matching grant (%j)", (result) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(RemoveMemberDialog, props)
        scene
          .expectExact(ReadMemberRemoval.make(target))
          .resolve(ReadMemberRemoval, result)
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: false
            })
          )
          .expectExact()
        expect(scene.current.all(open)).toHaveLength(0)
      })
    )
  )
)

it("reauthorizes on open and does not submit after the grant is revoked", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(RemoveMemberDialog, props)
        scene
          .resolve(ReadMemberRemoval, granted)
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: true
            })
          )
          .fire(open, "click", {})
          .expectExact(ReadMemberRemoval.make(target))
          .resolve(ReadMemberRemoval, MemberRemovalRead.Denied())
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: false
            })
          )
          .expect(alert)
          .toHaveText("You cannot remove this member.")
          .fire(confirm, "click", {})
          .expectExact()
        expect(
          scene.current.all(Locator.attr("aria-disabled", "true"))
        ).toHaveLength(1)
      })
    )
  ))

it("displays identity, restores focus on Escape, and ignores repeat submits while pending", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(RemoveMemberDialog, props)
        scene
          .resolve(ReadMemberRemoval, granted)
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: true
            })
          )
          .fire(open, "click", {})
          .resolve(ReadMemberRemoval, granted)
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: true
            })
          )
          .expect(Locator.text("Synthetic Person", { exact: true }))
          .toExist()
          .expect(Locator.text("person@example.test", { exact: true }))
          .toExist()
          .expect(Locator.text("Contributor", { exact: true }))
          .toExist()
          .fire(dialog, "cancel", {})
          .resolve(HtmlCommand.Focus, { found: true })
          .expectExact()
          .fire(open, "click", {})
          .resolve(ReadMemberRemoval, granted)
          .emitted(
            MemberRemovalEvent.ObservedRemovalCapability({
              ...target,
              canRemove: true
            })
          )
          .fire(confirm, "click", {})
          .expectExact(RemoveOrganizationMember.make(target))
          .keepPending(RemoveOrganizationMember)
          .fire(confirm, "click", {})
          .expectExact(RemoveOrganizationMember.make(target))
          .resolve(
            RemoveOrganizationMember,
            MemberRemovalResult.Confirmed({ receipt })
          )
          .emitted(MemberRemovalEvent.RemovedMember({ receipt }))
          .expectExact()
        expect(scene.current.all(dialog)).toHaveLength(0)
      })
    )
  ))

it.each([
  MemberRemovalResult.Unavailable(),
  MemberRemovalResult.Confirmed({
    receipt: { ...receipt, memberId: "different" }
  }),
  MemberRemovalResult.Confirmed({
    receipt: { ...receipt, organizationId: "different" }
  })
])(
  "does not confirm or allow a retry when the result is uncertain (%j)",
  (result) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(RemoveMemberDialog, props)
          scene
            .resolve(ReadMemberRemoval, granted)
            .emitted(
              MemberRemovalEvent.ObservedRemovalCapability({
                ...target,
                canRemove: true
              })
            )
            .fire(open, "click", {})
            .resolve(ReadMemberRemoval, granted)
            .emitted(
              MemberRemovalEvent.ObservedRemovalCapability({
                ...target,
                canRemove: true
              })
            )
            .fire(confirm, "click", {})
            .resolve(RemoveOrganizationMember, result)
            .emitted(
              MemberRemovalEvent.ObservedRemovalCapability({
                ...target,
                canRemove: false
              })
            )
            .expect(alert)
            .toHaveText("Could not confirm member removal.")
            .fire(confirm, "click", {})
            .fire(cancel, "click", {})
            .resolve(HtmlCommand.Focus, { found: true })
            .expectExact()
          expect(scene.current.all(open)).toHaveLength(0)
        })
      )
    )
)

it("keeps off-page selections and rejects wrong-scope or duplicate bulk results", () => {
  const selecting = { ...emptyBulkMemberSelection, selected: ["off-page"] }
  const anchored = selectMemberRows(selecting, {
    visible: ["first", "self", "last"],
    eligible: ["off-page", "first", "last"],
    clicked: "first"
  })
  const selection = selectMemberRows(anchored, {
    visible: ["first", "self", "last"],
    eligible: ["off-page", "first", "last"],
    clicked: "last",
    shift: true
  })
  expect(selection.selected).toStrictEqual(["off-page", "first", "last"])
  const pending = {
    ...selection,
    phase: BulkMemberPhase.Pending({
      memberIds: ["first", "last", "denied", "duplicate"]
    })
  }
  const confirmed = { ...receipt, memberId: "first" }
  const result = settleMemberRemovals(pending, target.organizationId, [
    { _tag: "Removed", receipt: confirmed },
    {
      _tag: "Removed",
      receipt: { ...receipt, memberId: "last", organizationId: "different" }
    },
    { _tag: "Denied", memberId: "denied" },
    { _tag: "Removed", receipt: { ...receipt, memberId: "duplicate" } },
    { _tag: "Denied", memberId: "duplicate" },
    { _tag: "Removed", receipt: { ...receipt, memberId: "off-page" } }
  ])
  expect(result).toStrictEqual({
    receipts: [confirmed],
    selection: {
      selected: ["off-page"],
      anchor: null,
      phase: BulkMemberPhase.Selecting(),
      uncertain: ["last", "duplicate"],
      outcome: { removed: 1, denied: 1, unconfirmed: 2 }
    }
  })
  expect(bulkMemberOutcome({ removed: 1, denied: 1, unconfirmed: 2 })).toBe(
    "1 member removed. 1 removal denied. 2 removals unconfirmed."
  )
})

it("dismisses bulk confirmation without asking for removal", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(BulkRemoveMembers, {
          count: 2,
          pending: false
        })
        scene
          .fire(cancel, "click", {})
          .emitted(BulkMemberDialogEvent.DismissedBulkRemoval())
          .expectExact()
        expect(scene.current.all(cancel)).toHaveLength(1)
      })
    )
  ))

it("does not reissue confirmation or dismiss the alert dialog while a batch runs", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(BulkRemoveMembers, {
          count: 2,
          pending: true
        })
        const bulkDialog = HtmlLocator.role("alertdialog", {
          name: "Remove selected members"
        })
        scene
          .expect(Locator.text("Removing 2 members…"))
          .toExist()
          .fire(bulkDialog, "cancel", {})
          .fire(
            HtmlLocator.role("button", { name: "Remove selected members" }),
            "click",
            {}
          )
          .expectExact()
        expect(scene.current.all(bulkDialog)).toHaveLength(1)
      })
    )
  ))
