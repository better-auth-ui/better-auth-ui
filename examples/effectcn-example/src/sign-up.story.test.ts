import { SignUpEmail, SignUpOutcome } from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect, Option, Redacted } from "effect"
import { expect, it } from "vitest"
import { SignUp, SignUpEvent, SignUpMessage } from "./components/auth/sign-up"

it("starts idle, blocks duplicate commands, and emits only payload-free acceptance", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(SignUp, {})
        const submit = SignUpMessage.Submitted({
          name: Redacted.make("Synthetic name"),
          email: Redacted.make("synthetic@example.test"),
          username: Redacted.make("synthetic.user"),
          password: Redacted.make(" synthetic-password ")
        })
        story.expectExact()
        expect(story.current.emitted).toStrictEqual([])
        for (const result of ["Rejected", "Unconfirmed"] as const) {
          story
            .send(submit)
            .keepPending(SignUpEmail)
            .send(submit)
            .expectExact(SignUpEmail)
          expect(story.model.phase).toStrictEqual({ _tag: "Pending" })
          story
            .resolve(SignUpEmail, SignUpOutcome.cases[result].make({}))
            .expectExact()
          expect(story.current.emitted).toStrictEqual([])
          expect(story.model.phase).toStrictEqual({
            _tag: "Editing",
            failed: true,
            visible: false,
            maybePasswordIssue: Option.none()
          })
        }
        story
          .send(submit)
          .expectExact(SignUpEmail)
          .resolve(SignUpEmail, SignUpOutcome.cases.Accepted.make({}))
          .emitted(SignUpEvent.Accepted())
          .send(submit)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
      })
    )
  ))

it.each([7, 8, 128, 129])(
  "validates a %i-character password before dispatch",
  (length) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const story = yield* Story.make(SignUp, {})
          const fields = {
            name: Redacted.make("Synthetic name"),
            email: Redacted.make("synthetic@example.test"),
            username: Redacted.make("synthetic.user"),
            password: Redacted.make("x".repeat(length))
          }
          story.send(SignUpMessage.Submitted(fields))
          const accepted = length === 8 || length === 128
          expect(story.model.phase).toStrictEqual(
            accepted
              ? { _tag: "Pending" }
              : {
                  _tag: "Editing",
                  failed: false,
                  visible: false,
                  maybePasswordIssue: Option.some(
                    length === 7
                      ? "Must be at least 8 characters"
                      : "Must be at most 128 characters"
                  )
                }
          )
          if (accepted) {
            story.expectExact(SignUpEmail.make(fields))
            story
              .resolve(SignUpEmail, SignUpOutcome.cases.Rejected.make({}))
              .expectExact()
          } else {
            story.expectExact()
          }
          expect(story.current.emitted).toStrictEqual([])
        })
      )
    )
)
