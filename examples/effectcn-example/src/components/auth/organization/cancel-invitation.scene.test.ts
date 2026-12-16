import { Effect, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  bulkInvitationOutcome,
  BulkInvitationPhase,
  emptyBulkInvitationSelection,
  selectBulkRows
} from "./bulk-cancel-invitations"
import {
  applyCancellationRefresh,
  CancellationEvent,
  CancelInvitation,
  emptyCancellationRefresh,
  recordCancellation,
  settleCancellationRefresh
} from "./cancel-invitation"
import {
  CancellationResult,
  CancelOrganizationInvitation
} from "./cancel-invitation-commands"
import { PeopleResult } from "./people-commands"

const target = { organizationId: "opened", invitationId: "first" }
const receipt = { ...target, action: "cancel" } as const
const button = HtmlLocator.role("button", { name: "Cancel invitation" })
const alert = HtmlLocator.role("alert")

it.each([
  { ...receipt, invitationId: "other" },
  { ...receipt, organizationId: "other" }
])(
  "keeps a cancellation retryable and silent on receipt mismatch (%j)",
  (wrong) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(CancelInvitation, target)
          scene
            .fire(button, "focus", {})
            .fire(button, "click", {})
            .expectExact(CancelOrganizationInvitation.make(target))
            .expect(Locator.attr("aria-disabled", "true"))
            .toExist()
            .keepPending(CancelOrganizationInvitation)
            .fire(button, "click", {})
            .expectExact(CancelOrganizationInvitation.make(target))
            .resolve(
              CancelOrganizationInvitation,
              CancellationResult.Confirmed({ receipt: wrong })
            )
            .expect(alert)
            .toHaveText("Could not cancel invitation.")
            .expect(Locator.attr("aria-disabled", "true"))
            .toBeAbsent()
            .expectExact()
            .fire(button, "click", {})
            .expectExact(CancelOrganizationInvitation.make(target))
            .resolve(
              CancelOrganizationInvitation,
              CancellationResult.Confirmed({ receipt })
            )
            .emitted(
              CancellationEvent.CanceledInvitation({
                receipt,
                restoreFocus: true
              })
            )
            .expectExact()
          expect(scene.current.all(button)).toHaveLength(0)
        })
      )
    )
)

it("does not request focus restoration if the user has moved away", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(CancelInvitation, target)
        scene
          .fire(button, "focus", {})
          .fire(button, "click", {})
          .keepPending(CancelOrganizationInvitation)
          .fire(button, "blur", {})
          .resolve(
            CancelOrganizationInvitation,
            CancellationResult.Confirmed({ receipt })
          )
          .emitted(
            CancellationEvent.CanceledInvitation({
              receipt,
              restoreFocus: false
            })
          )
        expect(scene.current.all(button)).toHaveLength(0)
      })
    )
  ))

const first = {
  id: target.invitationId,
  email: "first@example.test",
  role: "member",
  status: "pending",
  createdAt: "2026-01-01T00:00:00.000Z"
}
const second = { ...first, id: "second", email: "second@example.test" }
const third = { ...first, id: "third", email: "third@example.test" }
const snapshot = {
  organizationId: target.organizationId,
  canInvite: true,
  capacity: { invitationLimitReached: true },
  invitations: [first, second],
  members: []
}

it("applies only a matching refresh without undoing confirmed status or newer creation receipts", () => {
  expect(
    recordCancellation(emptyCancellationRefresh, target.organizationId, {
      ...receipt,
      organizationId: "other"
    })
  ).toBe(emptyCancellationRefresh)
  const started = recordCancellation(
    emptyCancellationRefresh,
    target.organizationId,
    receipt
  )
  expect(recordCancellation(started, target.organizationId, receipt)).toBe(
    started
  )
  const result = PeopleResult.Loaded({
    snapshot: Redacted.make({
      ...snapshot,
      capacity: { invitationLimitReached: false }
    })
  })
  expect(
    settleCancellationRefresh(started, target.organizationId, {
      _tag: "RefreshedCancellation",
      revision: 0,
      result
    })
  ).toBe(started)
  const failed = settleCancellationRefresh(started, target.organizationId, {
    _tag: "RefreshedCancellation",
    revision: started.revision,
    result: PeopleResult.Loaded({
      snapshot: Redacted.make({ ...snapshot, organizationId: "other" })
    })
  })
  expect(failed.failed).toBe(true)
  expect(applyCancellationRefresh(snapshot, failed)).toStrictEqual({
    ...snapshot,
    invitations: [{ ...first, status: "canceled" }, second]
  })
  const refreshed = settleCancellationRefresh(failed, target.organizationId, {
    _tag: "RefreshedCancellation",
    revision: started.revision,
    result
  })
  expect(refreshed.failed).toBe(false)
  expect(applyCancellationRefresh(snapshot, refreshed)).toStrictEqual({
    ...snapshot,
    capacity: { invitationLimitReached: false },
    invitations: [{ ...first, status: "canceled" }, second]
  })
  expect(
    applyCancellationRefresh(
      { ...snapshot, invitations: [third, first, second] },
      refreshed
    )
  ).toStrictEqual({
    ...snapshot,
    invitations: [third, { ...first, status: "canceled" }, second]
  })
})

it("selects only eligible rows, retains hidden selections, and locks the batch while pending", () => {
  const eligible = ["one", "two", "three", "hidden"]
  const visible = ["one", "two", "ineligible", "three"]
  const hidden = selectBulkRows(emptyBulkInvitationSelection, {
    eligible,
    visible: ["hidden"]
  })
  const anchored = selectBulkRows(hidden, { eligible, visible, clicked: "one" })
  const range = selectBulkRows(anchored, {
    eligible,
    visible,
    clicked: "three",
    shift: true
  })
  expect(range.selected).toStrictEqual(["hidden", "one", "two", "three"])
  expect(selectBulkRows(range, { eligible, visible }).selected).toStrictEqual([
    "hidden"
  ])
  expect(
    selectBulkRows(range, { eligible, visible, clicked: "ineligible" })
  ).toBe(range)
  const pending = {
    ...range,
    phase: BulkInvitationPhase.Pending({ invitationIds: range.selected })
  }
  expect(selectBulkRows(pending, { eligible, visible })).toBe(pending)
})

it.each([
  [0, 2, "0 invitations canceled. 2 cancellations not confirmed."],
  [1, 1, "1 invitation canceled. 1 cancellation not confirmed."],
  [2, 0, "2 invitations canceled."]
] as const)(
  "separates confirmed (%d) and unconfirmed (%d) cancellations",
  (canceled, unconfirmed, message) => {
    expect(bulkInvitationOutcome({ canceled, unconfirmed })).toBe(message)
  }
)
