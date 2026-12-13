import { SendVerificationEmail } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import { VerifyEmailLink } from "./components/auth/verify-email-link"

const statusRegion = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")
const send = HtmlLocator.role("button", { name: "Send Link" })
const resend = HtmlLocator.role("button", { name: "Resend Link" })

it("renders pending and bounded request outcomes without implying verification", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(VerifyEmailLink, {
          status: "unverified"
        })
        scene.expectExact()
        scene
          .expect(HtmlLocator.role("heading", { name: "Verify your email" }))
          .toExist()
        scene.expect(HtmlLocator.role("textbox")).toBeAbsent()
        scene.expect(HtmlLocator.role("link")).toBeAbsent()
        scene
          .fire(send, "click", {})
          .expectExact(SendVerificationEmail.make())
          .expect(send)
          .toHaveAttribute("aria-disabled", "true")
          .expect(statusRegion)
          .toHaveText("Requesting a link…")
          .resolve(SendVerificationEmail, "acknowledged")
          .expect(statusRegion)
          .toHaveText(
            "Link request accepted. Delivery and verification are not confirmed."
          )
          .expect(alert)
          .toHaveText("")
          .fire(resend, "click", {})
          .expectExact(SendVerificationEmail.make())
          .expect(resend)
          .toHaveAttribute("aria-disabled", "true")
          .resolve(SendVerificationEmail, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm the link request.")
          .expect(statusRegion)
          .toHaveText("")
          .expect(resend)
          .toHaveAttribute("type", "button")
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each([
  ["verified", statusRegion, "Email verified."],
  ["unavailable", alert, "Could not check your email verification status."]
] as const)(
  "renders consumer-supplied %s status without any action",
  (status, region, text) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(VerifyEmailLink, { status })
          scene.expectExact().expect(region).toHaveText(text)
          scene.expect(HtmlLocator.role("button")).toBeAbsent()
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
)
