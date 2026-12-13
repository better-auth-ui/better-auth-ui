import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  ReadRecipientInvitations,
  RecipientActionResult,
  RecipientListResult,
  ResolveRecipientInvitation
} from "./recipient-commands"
import { UserInvitations, UserInvitationsEvent } from "./user-invitations"

const invitation = {
  id: "invited-north",
  organizationName: "North Studio",
  role: "admin,owner,toString",
  createdAt: "2026-01-08T08:15:00.000Z"
}
const legacy = {
  ...invitation,
  id: "invited-south",
  organizationName: "South Studio",
  role: "member"
}

it("renders compound labels in order and accepts only the addressed row", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {
          roles: { admin: "Administrator", owner: "Lead", member: "Teammate" }
        })
        const row = Locator.tag("li")
        const north = Locator.text(invitation.organizationName, { exact: true })
        const compound = Locator.text("Administrator, Lead, toString", {
          exact: true
        })
        const ordinary = Locator.text("Teammate", { exact: true })
        const date = Locator.attr("datetime", invitation.createdAt)
        const request = {
          action: "accept",
          invitationId: invitation.id
        } as const

        scene
          .expectExact(ReadRecipientInvitations)
          .resolve(
            ReadRecipientInvitations,
            RecipientListResult.Loaded({ invitations: [invitation, legacy] })
          )
          .expect(compound)
          .toExist()
          .expect(ordinary)
          .toExist()
          .expectExact()
        expect(scene.current.all(Locator.inside(row, date))).toHaveLength(2)

        const northRow = Locator.make("north invitation row", (root) =>
          row.all(root).filter((item) => north.all(item).length === 1)
        )
        const accept = Locator.inside(
          northRow,
          HtmlLocator.role("button", { name: "Accept" })
        )
        scene
          .fire(accept, "click", {})
          .expectExact(ResolveRecipientInvitation.make(request))
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.Confirmed({ receipt: request })
          )
          .emitted(
            UserInvitationsEvent.Accepted({ invitationId: invitation.id })
          )
          .expect(north)
          .toBeAbsent()
          .expect(compound)
          .toBeAbsent()
          .expect(ordinary)
          .toExist()
          .expectExact()
      })
    )
  ))
