import { SignOut as SignOutCommand } from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  SignOut,
  SignOutEvent,
  SignOutMessage
} from "./components/auth/sign-out"

it("runs one command per mount and emits only confirmed sign-out", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const confirmedStory = yield* Story.make(SignOut, {})
        confirmedStory.expectExact(SignOutCommand)
        expect(confirmedStory.current.emitted).toStrictEqual([])
        confirmedStory
          .resolve(SignOutCommand, "signedOut")
          .emitted(SignOutEvent.SignedOut())
          .send(SignOutMessage.Settled({ outcome: "signedOut" }))
          .expectExact()
        expect(confirmedStory.current.emitted).toStrictEqual([])

        const unconfirmedStory = yield* Story.make(SignOut, {})
        unconfirmedStory
          .expectExact(SignOutCommand)
          .resolve(SignOutCommand, "unconfirmed")
          .expectExact()
        expect(unconfirmedStory.current.emitted).toStrictEqual([])
      })
    )
  ))
