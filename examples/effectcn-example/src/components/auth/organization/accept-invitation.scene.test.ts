import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import { AcceptInvitation, AcceptInvitationEvent } from "./accept-invitation"
import {
  ReadRecipientInvitations,
  RecipientActionResult,
  RecipientListResult,
  ResolveRecipientInvitation
} from "./recipient-commands"

const invitation = {
  id: "invited-north",
  organizationName: "North Studio",
  role: "member",
  createdAt: "2026-01-08T08:15:00.000Z"
}
const other = {
  ...invitation,
  id: "invited-south",
  organizationName: "South Studio"
}
const loaded = RecipientListResult.Loaded({ invitations: [other, invitation] })
const accept = HtmlLocator.role("button", { name: "Accept" })
const reject = HtmlLocator.role("button", { name: "Reject invitation" })
const alert = HtmlLocator.role("alert")
const status = HtmlLocator.role("status")
const addressed = Locator.text(invitation.organizationName, { exact: true })
const unaddressed = Locator.text(other.organizationName, { exact: true })
const returnButton = HtmlLocator.role("button", { name: "Return" })
const skeleton = Locator.attr("data-slot", "skeleton")
const unavailableText =
  "This invitation is invalid, expired, or has already been handled."

it("keeps the card layout mounted while the invitation loads", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AcceptInvitation, {
          invitationId: invitation.id
        })
        const skeletonIn = (slot: string) =>
          Locator.inside(Locator.attr("data-slot", slot), skeleton)
        scene
          .expect(status)
          .toHaveText("Loading invitation…")
          .expect(Locator.text("Organization invitation", { exact: true }))
          .toExist()
          .expect(accept)
          .toBeAbsent()
          .expect(reject)
          .toBeAbsent()
          .expect(returnButton)
          .toBeAbsent()
          .expectExact(ReadRecipientInvitations)
        expect(scene.current.all(skeletonIn("card-header"))).toHaveLength(1)
        expect(scene.current.all(skeletonIn("card-content"))).toHaveLength(3)
        expect(scene.current.all(skeletonIn("card-footer"))).toHaveLength(2)
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .resolve(ReadRecipientInvitations, loaded)
          .expect(skeleton)
          .toBeAbsent()
          .expect(accept)
          .toExist()
          .expect(reject)
          .toExist()
          .expectExact()
      })
    )
  ))

it.each([
  ["member", undefined, undefined, "Member"],
  ["member", undefined, { member: "Membre" }, "Membre"],
  ["member", { member: "Teammate" }, { member: "Membre" }, "Teammate"],
  ["support", { support: "Assistance" }, undefined, "Assistance"],
  ["admin", { support: "Assistance" }, { admin: "Administrateur" }, "admin"],
  ["toString", undefined, undefined, "toString"],
  [
    "admin,member",
    undefined,
    { admin: "Administrateur" },
    "Administrateur, Member"
  ],
  [
    "owner, support,toString,member",
    { owner: "Lead", support: "Assistance" },
    { member: "Membre" },
    "Lead, Assistance, toString, member"
  ]
] as const)(
  "renders role %s using the supplied role map or its raw key",
  (role, roles, localization, label) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AcceptInvitation, {
            invitationId: invitation.id,
            ...(roles === undefined ? {} : { roles }),
            ...(localization === undefined ? {} : { localization })
          })
          scene
            .resolve(
              ReadRecipientInvitations,
              RecipientListResult.Loaded({
                invitations: [{ ...invitation, role }]
              })
            )
            .expect(Locator.tag("dd"))
            .toHaveText(label)
            .expect(
              Locator.text(
                `You've been invited to join North Studio as ${label}.`,
                { exact: true }
              )
            )
            .toExist()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
)

const supportLabel = "Assistance {{organization}} $$"

it.each([
  ["support", supportLabel],
  ["support,member", "Assistance {{organization}} $$, Membre"]
])(
  "renders translated detail controls for %s without rewriting inserted values",
  (roleToken, role) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const subject = {
            ...invitation,
            organizationName: "Studio {{role}} $&",
            role: roleToken
          }
          const receipt = {
            action: "accept",
            invitationId: subject.id
          } as const
          const scene = yield* HtmlScene.make(AcceptInvitation, {
            invitationId: subject.id,
            roles: { support: supportLabel, member: "Membre" },
            localization: {
              accept: "Accepter",
              rejectInvitation: "Refuser l’invitation",
              acceptInvitationTitle: "Invitation de l’organisation",
              acceptInvitationDescription:
                "Rôle : {{role}} — Équipe : {{organization}}.",
              role: "Fonction",
              invitationUnavailable: "Invitation indisponible",
              invitationUnavailableDescription: "Ce lien n’est plus valide.",
              return: "Revenir"
            }
          })
          scene
            .resolve(
              ReadRecipientInvitations,
              RecipientListResult.Loaded({ invitations: [subject] })
            )
            .expect(
              Locator.text("Invitation de l’organisation", { exact: true })
            )
            .toExist()
            .expect(Locator.tag("dt"))
            .toHaveText("Fonction")
            .expect(Locator.tag("dd"))
            .toHaveText(role)
            .expect(
              Locator.text(`Rôle : ${role} — Équipe : Studio {{role}} $&.`, {
                exact: true
              })
            )
            .toExist()
            .expect(
              HtmlLocator.role("button", { name: "Refuser l’invitation" })
            )
            .toExist()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          const translatedReturn = HtmlLocator.role("button", {
            name: "Revenir"
          })
          scene
            .fire(HtmlLocator.role("button", { name: "Accepter" }), "click", {})
            .expectExact(ResolveRecipientInvitation.make(receipt))
            .resolve(
              ResolveRecipientInvitation,
              RecipientActionResult.InvitationUnavailable()
            )
            .expect(
              HtmlLocator.role("heading", { name: "Invitation indisponible" })
            )
            .toExist()
            .expect(alert)
            .toHaveText("Ce lien n’est plus valide.")
            .expect(translatedReturn)
            .toExist()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(translatedReturn, "click", {})
            .expectExact()
            .emitted(AcceptInvitationEvent.Returned())
        })
      )
    )
)

it.each([
  RecipientActionResult.NotFound(),
  RecipientActionResult.InvitationUnavailable()
])("allows only Return after $_tag", (result) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AcceptInvitation, {
          invitationId: invitation.id
        })
        scene
          .resolve(ReadRecipientInvitations, loaded)
          .fire(accept, "click", {})
          .resolve(ResolveRecipientInvitation, result)
          .expect(alert)
          .toHaveText(unavailableText)
          .expect(addressed)
          .toBeAbsent()
          .expect(accept)
          .toBeAbsent()
          .expect(reject)
          .toBeAbsent()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(returnButton, "click", {})
          .expectExact()
          .emitted(AcceptInvitationEvent.Returned())
      })
    )
  )
)

it.each(["accept", "reject"] as const)(
  "only runs %s after a click and only emits on a matching receipt",
  (action) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AcceptInvitation, {
            invitationId: invitation.id
          })
          const button = action === "accept" ? accept : reject
          const actionBusy = Locator.attr("data-loading", "")
          const receipt = { action, invitationId: invitation.id }
          scene
            .expect(status)
            .toHaveText("Loading invitation…")
            .expectExact(ReadRecipientInvitations)
            .resolve(ReadRecipientInvitations, loaded)
            .expect(addressed)
            .toExist()
            .expect(unaddressed)
            .toBeAbsent()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(button, "click", {})
            .keepPending(ResolveRecipientInvitation)
            .expect(accept)
            .toHaveAttribute("disabled", "")
            .expect(reject)
            .toHaveAttribute("disabled", "")
            .expect(button)
            .toHaveAttribute("aria-busy", "true")
            .expect(button)
            .toHaveAttribute("data-loading", "")
            .expect(returnButton)
            .toBeAbsent()
            .expectExact(ResolveRecipientInvitation.make(receipt))
          expect(scene.current.all(actionBusy)).toHaveLength(1)
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .resolve(
              ResolveRecipientInvitation,
              RecipientActionResult.Confirmed({
                receipt: { ...receipt, invitationId: other.id }
              })
            )
            .expect(alert)
            .toHaveText("Could not respond to the invitation.")
            .expect(actionBusy)
            .toBeAbsent()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(button, "click", {})
            .expectExact(ResolveRecipientInvitation.make(receipt))
            .resolve(
              ResolveRecipientInvitation,
              RecipientActionResult.Confirmed({
                receipt: {
                  ...receipt,
                  action: action === "accept" ? "reject" : "accept"
                }
              })
            )
            .expect(alert)
            .toHaveText("Could not respond to the invitation.")
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(button, "click", {})
            .expectExact(ResolveRecipientInvitation.make(receipt))
            .resolve(
              ResolveRecipientInvitation,
              RecipientActionResult.Confirmed({ receipt })
            )
            .expect(addressed)
            .toBeAbsent()
            .expect(accept)
            .toBeAbsent()
            .expect(reject)
            .toBeAbsent()
            .expect(status)
            .toHaveText(
              action === "accept"
                ? "Invitation accepted."
                : "Invitation rejected."
            )
            .expectExact()
            .emitted(
              action === "accept"
                ? AcceptInvitationEvent.Accepted({
                    invitationId: invitation.id
                  })
                : AcceptInvitationEvent.Rejected({
                    invitationId: invitation.id
                  })
            )
        })
      )
    )
)

it.each([
  ["foreign", "private-foreign", loaded, unavailableText],
  [
    "missing",
    invitation.id,
    RecipientListResult.Loaded({ invitations: [] }),
    unavailableText
  ],
  [
    "signed out",
    invitation.id,
    RecipientListResult.SignedOut(),
    "Sign in to view this invitation."
  ],
  [
    "unverified",
    invitation.id,
    RecipientListResult.VerificationRequired(),
    "Verify your email to view this invitation."
  ],
  [
    "offline",
    invitation.id,
    RecipientListResult.Unavailable(),
    "Could not load the invitation."
  ]
] as const)(
  "does not show details or resolution actions when %s",
  (name, invitationId, result, text) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AcceptInvitation, {
            invitationId
          })
          scene
            .resolve(ReadRecipientInvitations, result)
            .expect(alert)
            .toHaveText(text)
            .expect(addressed)
            .toBeAbsent()
            .expect(unaddressed)
            .toBeAbsent()
            .expect(accept)
            .toBeAbsent()
            .expect(reject)
            .toBeAbsent()
            .expectExact()
          expect(scene.current.emitted).toStrictEqual([])
          if (name === "foreign" || name === "missing") {
            scene
              .fire(returnButton, "click", {})
              .expect(alert)
              .toHaveText(text)
              .expectExact()
              .emitted(AcceptInvitationEvent.Returned())
          } else {
            scene.expect(returnButton).toBeAbsent()
          }
        })
      )
    )
)

it.each(["", "invalid/id", "x".repeat(129)])(
  "does not request malformed invitation IDs (%j)",
  (invitationId) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AcceptInvitation, {
            invitationId
          })
          scene
            .expectExact()
            .expect(alert)
            .toHaveText(unavailableText)
            .expect(accept)
            .toBeAbsent()
            .expect(reject)
            .toBeAbsent()
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .fire(returnButton, "click", {})
            .expectExact()
            .emitted(AcceptInvitationEvent.Returned())
        })
      )
    )
)
