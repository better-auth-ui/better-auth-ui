import { SignOut as SignOutCommand } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import { SignOut, SignOutEvent } from "./components/auth/sign-out"

it("shows the pending spinner, then an alert only when sign-out is unconfirmed", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pending = HtmlLocator.role("status", { name: "Loading" })
        const alert = HtmlLocator.role("alert")
        for (const outcome of ["unconfirmed", "signedOut"] as const) {
          const scene = yield* HtmlScene.make(SignOut, {})
          scene
            .expect(pending)
            .toExist()
            .expect(alert)
            .toBeAbsent()
            .resolve(SignOutCommand, outcome)
            .expect(pending)
            .toBeAbsent()
          expect(scene.all(alert)).toHaveLength(
            outcome === "unconfirmed" ? 1 : 0
          )
          if (outcome === "unconfirmed") {
            scene.expect(Locator.text("Could not confirm sign-out.")).toExist()
          } else {
            scene.emitted(SignOutEvent.SignedOut()).expect(alert).toBeAbsent()
          }
        }
      })
    )
  ))
