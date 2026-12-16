import { SignInEmail, SignInOutcome } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Effect, Layer, Redacted } from "effect"
import { expect, it } from "vitest"
import { SignIn } from "./components/auth/sign-in"

it("runs the shared component and its fields with an in-memory command layer", () => {
  const attempts: boolean[] = []
  const fixture = SignInEmail.toLayer(({ email, password }) =>
    Effect.sync(() => {
      const valid =
        Redacted.value(email) === "synthetic@example.test" &&
        Redacted.value(password) === "synthetic-password"
      attempts.push(valid)
      return valid
        ? SignInOutcome.cases.Accepted.make({})
        : SignInOutcome.cases.Rejected.make({ reason: "credentials" })
    })
  )

  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SignIn, {})
        const submit = HtmlLocator.role("button", { name: "Sign In" })
        const password = HtmlLocator.label("Password", { exact: true })
        yield* play.type(HtmlLocator.label("Email"), "synthetic@example.test")
        yield* play.type(password, "wrong-password")
        yield* play.click(submit)
        yield* play.expect(Locator.text("Invalid email or password")).toExist()
        yield* play.expect(password).toHaveValue("wrong-password")
        yield* play.type(password, "synthetic-password")
        yield* play.click(submit)
        yield* play
          .expect(Locator.text("Invalid email or password"))
          .toBeAbsent()
        yield* play.expect(submit).toBeDisabled()
        expect(attempts).toStrictEqual([false, true])
      })
    ).pipe(Effect.provide(Layer.mergeAll(fixture, TestHost.layer())))
  )
})
