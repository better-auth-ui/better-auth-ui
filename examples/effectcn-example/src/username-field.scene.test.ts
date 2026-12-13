import { UserProfile } from "./components/auth/settings/user-profile"
import { AccountSettingsEvent } from "./components/auth/settings/shared-definition"
import {
  AuthSettings,
  ReadAccountSettings,
  SignUpEmail,
  SignUpOutcome,
  UpdateAccountProfile,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import { signUpFromSettings } from "./components/auth/sign-up"

it("renders a localized, bounded raw field and separate optional display field only for configured signup", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        for (const configured of [true, false]) {
          const registration = yield* signUpFromSettings.pipe(
            Effect.provide(
              AuthSettings.layer({
                emailAndPassword: { strengthMeter: false },
                authClient: createAuthClient({ baseURL: "http://127.0.0.1:9" }),
                plugins: configured
                  ? [
                      usernamePlugin({
                        displayUsername: true,
                        minUsernameLength: 5,
                        maxUsernameLength: 19,
                        usernamePrefix: "@",
                        localization: {
                          usernamePlaceholder: "Raw handle",
                          displayUsernamePlaceholder: "Shown handle"
                        }
                      })
                    ]
                  : []
              })
            )
          )
          expect(registration.mode).toBe("legacy")
          if (registration.mode !== "legacy") return
          const scene = yield* HtmlScene.make(registration.component, {})
          const raw = Locator.attr("name", "username")
          const display = Locator.attr("name", "displayUsername")
          scene.expect(raw).toHaveAttribute("minlength", configured ? "5" : "3")
          scene
            .expect(raw)
            .toHaveAttribute("maxlength", configured ? "19" : "30")
          if (configured) {
            scene.expect(raw).toHaveAttribute("placeholder", "Raw handle")
            scene.expect(display).toHaveAttribute("placeholder", "Shown handle")
            scene.expect(Locator.text("@")).toExist()
          } else {
            scene.expect(display).toBeAbsent()
          }
          const fields = {
            name: "Fixture",
            email: "form@example.test",
            password: "fixture-form-password",
            username: "raw.form",
            displayUsername: "DisplayForm"
          }
          scene
            .fire(HtmlLocator.role("form", { name: "Sign Up" }), "submit", {
              fields,
              entries: Object.entries(fields)
            })
            .expectExact(
              SignUpEmail.make({
                name: Redacted.make(fields.name),
                email: Redacted.make(fields.email),
                password: Redacted.make(fields.password),
                username: Redacted.make(fields.username),
                ...(configured && {
                  displayUsername: Redacted.make(fields.displayUsername)
                })
              })
            )
            .resolve(SignUpEmail, SignUpOutcome.cases.Rejected.make({}))
        }
      })
    )
  ))

it("saves and reloads distinct profile fields without including the prefix in either value", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserProfile, {
          profile: {
            avatar: false,
            name: false,
            usernameOptions: {
              displayUsername: true,
              minUsernameLength: 2,
              maxUsernameLength: 10,
              usernamePrefix: "@"
            }
          }
        })
        const profile = {
          name: "Fixture",
          username: "original",
          displayUsername: "FirstDisplay",
          email: "example@example.test",
          emailVerified: false,
          image: null
        }
        const loaded = { _tag: "Loaded", profile, sessions: [] } as const
        const fields = { username: "ab", displayUsername: "NextDisplay" }
        scene
          .resolve(ReadAccountSettings, loaded)
          .expect(Locator.attr("name", "username"))
          .toHaveValue(profile.username)
          .expect(Locator.attr("name", "displayUsername"))
          .toHaveValue(profile.displayUsername)
          .fire(HtmlLocator.role("form", { name: "User profile" }), "submit", {
            fields,
            entries: Object.entries(fields)
          })
          .expectExact(UpdateAccountProfile.make(fields))
          .resolve(UpdateAccountProfile, "confirmed")
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, ...fields }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(Locator.attr("name", "username"))
          .toHaveValue(fields.username)
          .expect(Locator.attr("name", "displayUsername"))
          .toHaveValue(fields.displayUsername)
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
