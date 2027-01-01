import {
  ConfirmAccountEmailChange,
  ReadAccountSettings,
  RequestAccountEmailChange,
  UpdateAccountProfile
} from "@better-auth-ui/effect-ui"
import { Effect, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  AccountSettings,
  AccountSettingsEvent
} from "./components/auth/settings/account-settings"
import { ChangeEmail } from "./components/auth/settings/change-email-component"
import { Settings } from "./components/auth/settings/settings"
import { UserProfile } from "./components/auth/settings/user-profile"

const profile = {
  name: "Example Account",
  username: "example.account",
  email: "current@example.test",
  emailVerified: true,
  image: null
}
const loaded = { _tag: "Loaded", profile, sessions: [] } as const
const form = (name: string) => HtmlLocator.role("form", { name })
const heading = (name: string) => HtmlLocator.role("heading", { name })
const label = (name: string) => HtmlLocator.label(name, { exact: true })
const submit = (fields: globalThis.Record<string, string>) => ({
  fields,
  entries: Object.entries(fields)
})

it("renders only the configured profile card and saves only its visible fields", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(UserProfile, {
          className: "profile-card",
          profile: { username: false, avatar: false }
        })
        scene
          .resolve(ReadAccountSettings, loaded)
          .expect(Locator.className("profile-card"))
          .toHaveAttribute("data-slot", "card")
          .expect(form("Change email"))
          .toBeAbsent()
          .expect(heading("Appearance"))
          .toBeAbsent()
          .expect(heading("Manage accounts"))
          .toBeAbsent()
          .expect(label("Username"))
          .toBeAbsent()
          .expect(label("Avatar file"))
          .toBeAbsent()
          .fire(form("User profile"), "submit", submit({ name: " " }))
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a name.")
          .fire(
            form("User profile"),
            "submit",
            submit({ name: "Updated", username: "ignored" })
          )
          .expectExact(UpdateAccountProfile.make({ name: "Updated" }))
          .resolve(UpdateAccountProfile, "confirmed")
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, name: "Updated" }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(label("Name"))
          .toHaveValue("Updated")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("renders only the email card and refreshes the address after verification", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ChangeEmail, {
          className: "email-card"
        })
        const email = form("Change email")
        const newEmail = "other@example.test"
        scene
          .resolve(ReadAccountSettings, loaded)
          .expect(Locator.className("email-card"))
          .toHaveAttribute("data-slot", "card")
          .expect(form("User profile"))
          .toBeAbsent()
          .expect(heading("Appearance"))
          .toBeAbsent()
          .expect(heading("Manage accounts"))
          .toBeAbsent()
          .expect(label("Email"))
          .toHaveValue(profile.email)
          .fire(email, "submit", submit({ email: profile.email }))
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a different email address.")
          .fire(email, "submit", submit({ email: newEmail }))
          .expectExact(RequestAccountEmailChange.make({ newEmail }))
          .resolve(RequestAccountEmailChange, "confirmed")
          .fire(email, "submit", submit({ otp: "1" }))
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a six-digit code.")
          .fire(email, "submit", submit({ otp: "123456" }))
          .expectExact(
            ConfirmAccountEmailChange.make({
              newEmail,
              code: Redacted.make("123456")
            })
          )
          .resolve(ConfirmAccountEmailChange, "confirmed")
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, email: newEmail }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(label("Email"))
          .toHaveValue(newEmail)
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("keeps the installed account defaults and permits both layouts to hide optional cards", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const options = {
          theme: "system",
          accountHref: "/settings/account"
        } as const
        const extrasHidden = {
          showAppearance: false,
          showManageAccounts: false
        } as const
        const account = yield* HtmlScene.make(AccountSettings, options)
        account
          .resolve(ReadAccountSettings, loaded)
          .expect(HtmlLocator.role("link", { name: "Account" }))
          .toHaveAttribute("href", "/settings/account")
          .expect(heading("Appearance"))
          .toExist()
          .expect(heading("Manage accounts"))
          .toExist()

        const accountPanel = yield* HtmlScene.make(AccountSettings, {
          ...options,
          ...extrasHidden,
          className: "account-panel"
        })
        accountPanel
          .resolve(ReadAccountSettings, loaded)
          .expect(Locator.className("account-panel"))
          .toExist()
          .expect(heading("Appearance"))
          .toBeAbsent()
          .expect(heading("Manage accounts"))
          .toBeAbsent()

        const settings = yield* HtmlScene.make(Settings, options)
        settings
          .resolve(ReadAccountSettings, loaded)
          .expect(HtmlLocator.role("link", { name: "Account" }))
          .toHaveAttribute("href", "/settings/account")
          .expect(heading("Appearance"))
          .toExist()
          .expect(heading("Manage accounts"))
          .toExist()

        const settingsPanel = yield* HtmlScene.make(Settings, {
          ...options,
          ...extrasHidden,
          hideNav: true,
          className: "settings-panel"
        })
        settingsPanel
          .resolve(ReadAccountSettings, loaded)
          .expect(Locator.className("settings-panel"))
          .toExist()
          .expect(HtmlLocator.role("navigation"))
          .toBeAbsent()
          .expect(form("User profile"))
          .toExist()
          .expect(form("Change email"))
          .toExist()
          .expect(heading("Appearance"))
          .toBeAbsent()
          .expect(heading("Manage accounts"))
          .toBeAbsent()
        expect(settingsPanel.current.emitted).toStrictEqual([])
      })
    )
  ))
