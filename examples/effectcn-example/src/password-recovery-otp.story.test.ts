import {
  RequestPasswordResetOtp,
  ResetPasswordOtp
} from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect, Option, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  PasswordRecoveryOtp,
  PasswordRecoveryOtpEvent as Event,
  PasswordRecoveryOtpMessage as Message
} from "./components/auth/password-recovery-otp"

const email = Redacted.make("recovery@example.test")
const code = Redacted.make("012345")
const password = Redacted.make(" synthetic password ")
const request = Message.Requested({ email })
const reset = Message.ResetSubmitted({ email, code, password })

it("requires deliberate request and reset and emits only reset intent", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(PasswordRecoveryOtp, {})
        story.expectExact().send(reset).expectExact()
        story
          .send(request)
          .keepPending(RequestPasswordResetOtp)
          .send(request)
          .send(reset)
          .expectExact(RequestPasswordResetOtp.make({ email }))
          .resolve(RequestPasswordResetOtp, "unconfirmed")
          .send(reset)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(request)
          .expectExact(RequestPasswordResetOtp.make({ email }))
          .resolve(RequestPasswordResetOtp, "acknowledged")
          .send(request)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(reset)
          .keepPending(ResetPasswordOtp)
          .send(reset)
          .send(request)
          .send(Message.ReturnedToRequest())
          .expectExact(ResetPasswordOtp.make({ email, code, password }))
          .resolve(ResetPasswordOtp, "unconfirmed")
        expect(story.current.emitted).toStrictEqual([])
        story
          .send(reset)
          .expectExact(ResetPasswordOtp.make({ email, code, password }))
          .resolve(ResetPasswordOtp, "reset")
          .emitted(Event.PasswordReset())
          .send(Message.ReturnedToRequest())
          .send(reset)
          .send(request)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
      })
    )
  ))

it("rejects invalid local input without storing values or requesting a code automatically", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(PasswordRecoveryOtp, {})
        story
          .send(Message.Requested({ email: Redacted.make("not-an-address") }))
          .expectExact()
          .send(request)
          .keepPending(RequestPasswordResetOtp)
          .expectExact(RequestPasswordResetOtp.make({ email }))
        expect(story.current.model).toStrictEqual({
          phase: { _tag: "Requesting" }
        })
        story
          .resolve(RequestPasswordResetOtp, "acknowledged")
          .send(
            Message.ResetSubmitted({
              email,
              code: Redacted.make("12345a"),
              password
            })
          )
          .expectExact()
          .send(
            Message.ResetSubmitted({
              email,
              code,
              password: Redacted.make("1234567")
            })
          )
          .expectExact()
          .send(
            Message.ResetSubmitted({
              email,
              code,
              password: Redacted.make("x".repeat(129))
            })
          )
          .expectExact()
          .send(Message.Edited())
          .expectExact()
        expect(story.current.model).toStrictEqual({
          phase: { _tag: "Reset", visible: false, maybeIssue: Option.none() }
        })
        story.send(Message.ReturnedToRequest()).expectExact()
        expect(story.current.model).toStrictEqual({
          phase: { _tag: "Request", maybeIssue: Option.none() }
        })
      })
    )
  ))
