import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  ResetLinkSent,
  ResetLinkSentEvent
} from "./components/auth/reset-link-sent"

it("shows a generic acknowledgement and emits only the selected intent", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ResetLinkSent, {})
        const returnButton = HtmlLocator.role("button", {
          name: /^Use a different email$/u
        })
        const signIn = HtmlLocator.role("button", { name: /^Sign In$/u })
        scene
          .expectExact()
          .expect(HtmlLocator.role("status"))
          .toHaveText(
            "If the address is eligible, check your email for a reset link."
          )
          .expect(HtmlLocator.role("form"))
          .toBeAbsent()
          .expect(HtmlLocator.role("link"))
          .toBeAbsent()
          .expect(returnButton)
          .toHaveAttribute("type", "button")
          .expect(signIn)
          .toHaveAttribute("type", "button")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(returnButton, "click", {})
          .emitted(ResetLinkSentEvent.ReturnRequested())
          .expectExact()
          .fire(signIn, "click", {})
          .emitted(ResetLinkSentEvent.SignInRequested())
          .expectExact()
      })
    )
  ))
