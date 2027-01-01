import {
  AuthSettings,
  phoneNumberPlugin,
  SignInEmail,
  SignInUsername,
  SignInOutcome,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Phase } from "./components/auth/sign-in/definition"
import { expect, it } from "vitest"
import { SignIn, signInFromSettings } from "./components/auth/sign-in"

const form = HtmlLocator.role("form", { name: "Sign In" })
const phoneLink = HtmlLocator.role("link", {
  name: "Continue with Phone number"
})

it("places a native phone link in the installed submit group before social providers", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SignIn, {
      phoneNumberHref: "/auth/phone-number",
      exampleLayout: true
    })
    scene.expect(phoneLink).toHaveAttribute("href", "/auth/phone-number")
    expect(scene.all(phoneLink)[0]?.tag).toBe("a")
    expect(Locator.textOf(scene.get(form))).toContain(
      "Sign InContinue with Phone number"
    )
    expect(Locator.textOf(scene.get(form))).not.toContain("GitHub")
  }).pipe(Effect.scoped, Effect.runPromise))

it.each([false, true])(
  "uses both localization layers and preserves credential submission (username: %s)",
  (username) =>
    Effect.gen(function* () {
      const component = yield* signInFromSettings
      const scene = yield* HtmlScene.make(component, {
        phoneNumberHref: "/auth/mobile"
      })
      const entry = HtmlLocator.role("link", { name: "Use Mobile" })
      scene.expect(entry).toHaveAttribute("href", "/auth/mobile")
      const fields = username
        ? { identifier: "example-user", password: "synthetic-password" }
        : { email: "example@example.test", password: "synthetic-password" }
      scene
        .fire(form, "submit", { fields, entries: Object.entries(fields) })
        .expect(entry)
        .toHaveAttribute("aria-disabled", "true")
      if (username)
        scene
          .expectExact(SignInUsername)
          .resolve(SignInUsername, SignInOutcome.cases.Accepted.make({}))
      else
        scene
          .expectExact(SignInEmail)
          .resolve(SignInEmail, SignInOutcome.cases.Accepted.make({}))
      scene.emitted({ _tag: "SignedIn" }).given((model) => {
        expect(Phase.is("Accepted")(model.phase)).toBe(true)
        return model
      })
    }).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          localization: { auth: { continueWith: "Use {{provider}}" } },
          plugins: [
            phoneNumberPlugin({
              path: "mobile",
              localization: { phoneNumber: "Mobile" }
            }),
            ...(username ? [usernamePlugin()] : [])
          ]
        })
      ),
      Effect.scoped,
      Effect.runPromise
    )
)

it.each([false, true])(
  "omits the phone entry without an enabled route (registered: %s)",
  (registered) =>
    Effect.gen(function* () {
      const component = yield* signInFromSettings
      const scene = yield* HtmlScene.make(component, {
        phoneNumberHref: "/auth/phone-number"
      })
      expect(scene.all(phoneLink)).toHaveLength(0)
      scene
        .expect(HtmlLocator.role("button", { name: "Sign In" }))
        .toBeDisabled(false)
    }).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins: registered ? [phoneNumberPlugin({ signIn: false })] : []
        })
      ),
      Effect.scoped,
      Effect.runPromise
    )
)
