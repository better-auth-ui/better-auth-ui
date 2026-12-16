import { SignInEmail, SignInOutcome } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import { SignIn } from "./components/auth/sign-in"

const email = HtmlLocator.label("Email")
const password = HtmlLocator.label("Password", { exact: true })
const submit = HtmlLocator.role("button", { name: "Sign In" })
const form = HtmlLocator.role("form", { name: "Sign In" })

it("locks the credential fields until a rejected request settles", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SignIn, {})
        // Scene does not retain DOM-owned input values across renders. Supply the
        // native submit payload; Play covers actual typing into those controls.
        scene
          .fire(form, "submit", {
            fields: {
              email: "synthetic@example.test",
              password: "synthetic-password"
            },
            entries: [
              ["email", "synthetic@example.test"],
              ["password", "synthetic-password"]
            ]
          })
          .expectExact(SignInEmail)
          .expect(submit)
          .toBeDisabled()
          .expect(email)
          .toBeDisabled()
          .expect(password)
          .toBeDisabled()
          .resolve(
            SignInEmail,
            SignInOutcome.cases.Rejected.make({ reason: "credentials" })
          )
          .expect(Locator.text("Invalid email or password"))
          .toExist()
          .expect(submit)
          .toBeDisabled(false)
          .expect(email)
          .toBeDisabled(false)
          .expect(password)
          .toBeDisabled(false)
        expect(scene.all(HtmlLocator.role("alert"))).toHaveLength(1)
      })
    )
  ))
