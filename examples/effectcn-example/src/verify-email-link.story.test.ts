import { SendVerificationEmail } from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  VerifyEmailLink,
  VerifyEmailLinkMessage as Message
} from "./components/auth/verify-email-link"

it("runs only explicit no-args sends, one at a time, without emitting an event", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(VerifyEmailLink, {
          status: "unverified"
        })
        const send = Message.RequestedLink()
        story
          .expectExact()
          .send(send)
          .keepPending(SendVerificationEmail)
          .send(send)
          .expectExact(SendVerificationEmail.make())
          .resolve(SendVerificationEmail, "unconfirmed")
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(send)
          .expectExact(SendVerificationEmail.make())
          .resolve(SendVerificationEmail, "acknowledged")
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(send)
          .expectExact(SendVerificationEmail.make())
          .resolve(SendVerificationEmail, "acknowledged")
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each(["verified", "unavailable"] as const)(
  "never requests a link with %s status, even on a direct message",
  (status) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = yield* Story.make(VerifyEmailLink, { status })
          story.expectExact().send(Message.RequestedLink()).expectExact()
          expect(story.current.emitted).toStrictEqual([])
        })
      )
    )
)
