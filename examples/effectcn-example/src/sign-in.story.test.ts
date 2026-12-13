import { Story } from "effect/ui/testing"
import { SignInEmail, SignInOutcome } from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted } from "effect"
import { expect, it } from "vitest"
import { SignIn, SignInEvent, SignInMessage } from "./components/auth/sign-in"

const submit = ({
  email,
  password
}: {
  readonly email: string
  readonly password: string
}) =>
  SignInMessage.Submitted({
    email: Redacted.make(email),
    password: Redacted.make(password),
    rememberMe: true
  })

it("validates, dispatches one command, recovers from rejection and emits acceptance", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(SignIn, {})
        story.send(submit({ email: "not-an-email", password: "" }))
        expect(story.model.phase).toStrictEqual({
          _tag: "Editing",
          maybeEmailError: Option.some("Please enter a valid email address"),
          maybePasswordError: Option.some("This field is required"),
          maybeError: Option.none()
        })
        expect(story.pending).toHaveLength(0)

        story
          .send(
            submit({
              email: "  synthetic@example.test  ",
              password: "synthetic-password"
            })
          )
          .expectExact(
            SignInEmail.make({
              email: Redacted.make("synthetic@example.test"),
              password: Redacted.make("synthetic-password"),
              rememberMe: true
            })
          )
        expect(story.model.phase).toStrictEqual({ _tag: "Pending" })
        expect(JSON.stringify(story.model)).not.toContain("synthetic")
        story.resolve(
          SignInEmail,
          SignInOutcome.cases.Rejected.make({ reason: "credentials" })
        )
        expect(story.model.phase).toStrictEqual({
          _tag: "Editing",
          maybeEmailError: Option.none(),
          maybePasswordError: Option.none(),
          maybeError: Option.some("credentials")
        })

        story
          .send(
            submit({
              email: "synthetic@example.test",
              password: "synthetic-password"
            })
          )
          .expectExact(SignInEmail)
        story.resolve(SignInEmail, SignInOutcome.cases.Accepted.make({}))
        expect(story.model.phase).toStrictEqual({ _tag: "Accepted" })
        story.emitted(SignInEvent.SignedIn())
      })
    )
  ))
