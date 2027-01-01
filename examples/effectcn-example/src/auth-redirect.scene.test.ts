import { SessionStatus } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  AuthRedirect,
  AuthRedirectEvent
} from "./components/auth/auth-redirect"

it("shows the spinner, then an alert only when unavailable", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pending = HtmlLocator.role("status", { name: "Loading" })
        const alert = HtmlLocator.role("alert")
        const statuses = ["signedIn", "anonymous", "unavailable"] as const
        for (const status of statuses) {
          const scene = yield* HtmlScene.make(AuthRedirect, {})
          scene
            .expect(pending)
            .toExist()
            .expect(alert)
            .toBeAbsent()
            .resolve(SessionStatus, status)
            .expect(pending)
            .toBeAbsent()
          expect(scene.all(alert)).toHaveLength(
            status === "unavailable" ? 1 : 0
          )
          if (status === "unavailable") {
            const message = Locator.text("Could not check your session.")
            scene.expect(message).toExist()
          } else {
            scene
              .emitted(
                status === "signedIn"
                  ? AuthRedirectEvent.Continue()
                  : AuthRedirectEvent.SignIn()
              )
              .expect(alert)
              .toBeAbsent()
          }
        }
      })
    )
  ))
