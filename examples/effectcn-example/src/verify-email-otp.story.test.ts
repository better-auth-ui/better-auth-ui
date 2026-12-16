import {
  SendVerificationOtp,
  VerifyEmailOtp as VerifyCommand
} from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  VerifyEmailOtp,
  VerifyEmailOtpEvent,
  VerifyEmailOtpMessage as Message
} from "./components/auth/verify-email-otp"

it("serializes explicit sends and confirmations, and emits only verified intent", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(VerifyEmailOtp, {})
        const code = Redacted.make("012345")
        const submit = Message.Submitted({ code })
        const send = Message.RequestedCode()
        story.send(submit).expectExact()
        story
          .send(send)
          .keepPending(SendVerificationOtp)
          .send(send)
          .send(submit)
          .expectExact(SendVerificationOtp)
          .resolve(SendVerificationOtp, "unconfirmed")
          .send(submit)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(send)
          .resolve(SendVerificationOtp, "acknowledged")
          .send(send)
          .expectExact(SendVerificationOtp)
          .resolve(SendVerificationOtp, "unconfirmed")
          .send(Message.Submitted({ code: Redacted.make("12345a") }))
          .expectExact()
        story
          .send(submit)
          .keepPending(VerifyCommand)
          .send(send)
          .send(submit)
          .expectExact(VerifyCommand.make({ code }))
          .resolve(VerifyCommand, "unconfirmed")
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(submit)
          .expectExact(VerifyCommand.make({ code }))
          .resolve(VerifyCommand, "verified")
          .emitted(VerifyEmailOtpEvent.Verified())
          .send(send)
          .send(submit)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
      })
    )
  ))
