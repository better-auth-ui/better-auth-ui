import { SessionStatus } from "@better-auth-ui/effect-ui"
import { Story } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  AuthRedirect,
  AuthRedirectEvent,
  AuthRedirectMessage
} from "./components/auth/auth-redirect"

it("checks once per mount and emits only a payload-free browse intent", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        for (const [status, intent] of [
          ["signedIn", AuthRedirectEvent.Continue()],
          ["anonymous", AuthRedirectEvent.SignIn()],
          ["unavailable", undefined]
        ] as const) {
          const story = yield* Story.make(AuthRedirect, {})
          story.expectExact(SessionStatus)
          expect(story.current.emitted).toStrictEqual([])
          story.resolve(SessionStatus, status).expectExact()
          expect(story.current.emitted).toStrictEqual(intent ? [intent] : [])
          if (intent) story.emitted(intent)
          story.send(AuthRedirectMessage.Settled({ status })).expectExact()
          expect(story.current.emitted).toStrictEqual([])
        }
      })
    )
  ))
