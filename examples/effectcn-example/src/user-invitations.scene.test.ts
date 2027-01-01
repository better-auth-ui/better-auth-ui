import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  ReadRecipientInvitations,
  RecipientActionResult,
  RecipientListResult,
  ResolveRecipientInvitation
} from "./components/auth/organization/recipient-commands"
import {
  UserInvitations,
  UserInvitationsEvent
} from "./components/auth/organization/user-invitations"

const invitation = {
  id: "invited-north",
  organizationName: "North Studio",
  role: "member",
  createdAt: "2026-01-08T08:15:00.000Z"
}
const heading = (name: string) => HtmlLocator.role("heading", { name })
const accept = HtmlLocator.role("button", { name: "Accept" })
const reject = HtmlLocator.role("button", { name: "Reject invitation" })
const alert = HtmlLocator.role("alert")
const loaded = RecipientListResult.Loaded({ invitations: [invitation] })

it("keeps the heading visible while loading and hides actions behind the verified recipient gate", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {})
        scene
          .expect(heading("Invitations"))
          .toExist()
          .expect(HtmlLocator.role("status"))
          .toHaveText("Loading invitations…")
          .expectExact(ReadRecipientInvitations)
          .resolve(
            ReadRecipientInvitations,
            RecipientListResult.VerificationRequired()
          )
          .expect(heading("Verify your email to view invitations"))
          .toExist()
          .expect(accept)
          .toBeAbsent()
          .expect(reject)
          .toBeAbsent()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("distinguishes a read failure from an empty list and can retry", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {})
        scene
          .resolve(ReadRecipientInvitations, RecipientListResult.Unavailable())
          .expect(alert)
          .toHaveText("Could not load invitations.")
          .expect(heading("No invitations"))
          .toBeAbsent()
          .fire(HtmlLocator.role("button", { name: "Try again" }), "click", {})
          .expectExact(ReadRecipientInvitations)
          .resolve(
            ReadRecipientInvitations,
            RecipientListResult.Loaded({ invitations: [] })
          )
          .expect(heading("No invitations"))
          .toExist()
          .expect(alert)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("renders recipient metadata and removes confirmed acceptances, but not failed requests", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {})
        const receipt = {
          action: "accept",
          invitationId: invitation.id
        } as const
        const action = ResolveRecipientInvitation.make(receipt)
        const org = Locator.text(invitation.organizationName, { exact: true })
        scene
          .resolve(ReadRecipientInvitations, loaded)
          .expect(org)
          .toExist()
          .expect(Locator.text("Member", { exact: true }))
          .toExist()
          .expect(Locator.tag("time"))
          .toHaveAttribute("datetime", invitation.createdAt)
          .expect(Locator.tag("time"))
          .toHaveText(
            new Date(invitation.createdAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short"
            })
          )
          .fire(accept, "click", {})
          .expectExact(action)
          .keepPending(ResolveRecipientInvitation)
          .expect(accept)
          .toHaveAttribute("aria-busy", "true")
          .fire(reject, "click", {})
          .expectExact(action)
          .expect(org)
          .toExist()
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.InvitationUnavailable()
          )
          .expect(alert)
          .toHaveText("This invitation is no longer available.")
          .expect(org)
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(accept, "click", {})
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.Confirmed({ receipt })
          )
          .expect(org)
          .toBeAbsent()
          .expect(heading("No invitations"))
          .toExist()
          .emitted(
            UserInvitationsEvent.Accepted({ invitationId: invitation.id })
          )
      })
    )
  ))

it("renders a custom role and translated controls without changing how rows resolve", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const subject = {
          ...invitation,
          organizationName: "Support Studio",
          role: "support"
        }
        const unlisted = { ...invitation, id: "invited-other", role: "admin" }
        const receipt = { action: "reject", invitationId: subject.id } as const
        const scene = yield* HtmlScene.make(UserInvitations, {
          roles: { support: "Assistance" },
          localization: {
            admin: "Administrateur",
            invitations: "Invitations reçues",
            accept: "Accepter",
            rejectInvitation: "Refuser l’invitation",
            noInvitations: "Aucune invitation",
            userInvitationsEmptyDescription:
              "Les nouvelles invitations apparaîtront ici."
          }
        })
        scene
          .expect(heading("Invitations reçues"))
          .toExist()
          .resolve(
            ReadRecipientInvitations,
            RecipientListResult.Loaded({ invitations: [subject, unlisted] })
          )
          .expect(Locator.text("Assistance", { exact: true }))
          .toExist()
          .expect(Locator.text("admin", { exact: true }))
          .toExist()
          .expect(Locator.text("Administrateur", { exact: true }))
          .toBeAbsent()
          .expect(accept)
          .toBeAbsent()
          .expect(reject)
          .toBeAbsent()
          .expectExact()
        const translatedAccept = HtmlLocator.role("button", {
          name: "Accepter"
        })
        const translatedReject = HtmlLocator.role("button", {
          name: "Refuser l’invitation"
        })
        expect(scene.current.all(translatedAccept)).toHaveLength(2)
        expect(scene.current.all(translatedReject)).toHaveLength(2)
        expect(scene.current.emitted).toStrictEqual([])
        const subjectName = Locator.text(subject.organizationName, {
          exact: true
        })
        const subjectRow = Locator.make(
          "Support Studio invitation row",
          (root) =>
            Locator.all(root, Locator.tag("li")).filter(
              (row) => Locator.all(row, subjectName).length === 1
            )
        )
        scene
          .fire(Locator.inside(subjectRow, translatedReject), "click", {})
          .expectExact(ResolveRecipientInvitation.make(receipt))
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.Confirmed({ receipt })
          )
          .expect(Locator.text("Assistance", { exact: true }))
          .toBeAbsent()
          .expect(Locator.text("admin", { exact: true }))
          .toExist()
        const lastReceipt = { ...receipt, invitationId: unlisted.id }
        scene
          .fire(translatedReject, "click", {})
          .expectExact(ResolveRecipientInvitation.make(lastReceipt))
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.Confirmed({ receipt: lastReceipt })
          )
          .expect(heading("Aucune invitation"))
          .toExist()
          .expect(
            Locator.text("Les nouvelles invitations apparaîtront ici.", {
              exact: true
            })
          )
          .toExist()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("translates the verification notice without offering actions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {
          localization: {
            verifyEmailToViewInvitations: "Vérifiez votre courriel",
            verifyEmailToViewInvitationsDescription: "Vérification nécessaire."
          }
        })
        scene
          .resolve(
            ReadRecipientInvitations,
            RecipientListResult.VerificationRequired()
          )
          .expect(heading("Vérifiez votre courriel"))
          .toExist()
          .expect(Locator.text("Vérification nécessaire.", { exact: true }))
          .toExist()
          .expect(HtmlLocator.role("button"))
          .toBeAbsent()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("rejects directly and never emits a membership refresh for a rejection", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserInvitations, {})
        const receipt = {
          action: "reject",
          invitationId: invitation.id
        } as const
        scene
          .resolve(ReadRecipientInvitations, loaded)
          .fire(reject, "click", {})
          .expectExact(ResolveRecipientInvitation.make(receipt))
          .expect(HtmlLocator.role("dialog"))
          .toBeAbsent()
          .resolve(
            ResolveRecipientInvitation,
            RecipientActionResult.Confirmed({ receipt })
          )
          .expect(heading("No invitations"))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
