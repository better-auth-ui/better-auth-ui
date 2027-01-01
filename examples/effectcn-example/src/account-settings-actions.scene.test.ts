import * as AccountCommands from "@better-auth-ui/effect-ui"
import { Effect, Redacted } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { expect, it } from "vitest"
import {
  AccountSettings,
  AccountSettingsEvent
} from "./components/auth/settings/account-settings"
import { PrepareAccountAvatar } from "./components/auth/settings/commands"
import { AvatarPreparation } from "./components/auth/settings/definition"

const {
  ConfirmAccountEmailChange,
  ReadAccountSettings,
  RemoveAccountSession,
  RequestAccountEmailChange,
  SwitchAccountSession,
  UpdateAccountProfile
} = AccountCommands

const profile = {
  name: "Example Account",
  username: "example.account",
  email: "current@example.test",
  emailVerified: true,
  image: null
}

const active = {
  sessionId: "current-id",
  name: profile.name,
  email: profile.email,
  image: null,
  active: true
}
const other = {
  sessionId: "other-id",
  name: "Other Account",
  email: "other@example.test",
  image: null,
  active: false
}
const loaded = { _tag: "Loaded", profile, sessions: [active, other] } as const
const button = (name: string) => HtmlLocator.role("button", { name })
const form = (name: string) => HtmlLocator.role("form", { name })
const label = (name: string) => HtmlLocator.label(name, { exact: true })
const submit = (fields: globalThis.Record<string, string>) => ({
  fields,
  entries: Object.entries(fields)
})

it("saves the configured profile inputs and refreshes the persisted values only after acknowledgement", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          section: "profile",
          profile: { username: false }
        })
        scene
          .expect(HtmlLocator.role("heading", { name: "User profile" }))
          .toHaveText("User profile")
          .expectExact(ReadAccountSettings)
          .resolve(ReadAccountSettings, loaded)
          .expect(label("Name"))
          .toHaveAttribute("value", profile.name)
          .expect(label("Username"))
          .toBeAbsent()
          .expect(HtmlLocator.role("heading", { name: "Change email" }))
          .toBeAbsent()
          .fire(form("User profile"), "submit", submit({ name: " " }))
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a name.")
          .fire(
            form("User profile"),
            "submit",
            submit({ name: "Updated Account", username: "ignored" })
          )
          .expectExact(UpdateAccountProfile.make({ name: "Updated Account" }))
          .expect(button("Save changes"))
          .toBeDisabled()
          .resolve(UpdateAccountProfile, "confirmed")
          .expectExact(ReadAccountSettings)
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, name: "Updated Account" }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(label("Name"))
          .toHaveAttribute("value", "Updated Account")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("does not change the email until a new-address code is accepted; permits retry and cancel", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          section: "email"
        })
        const emailForm = form("Change email")
        const next = "next@example.test"
        scene
          .expect(HtmlLocator.role("heading", { name: "Change email" }))
          .toHaveText("Change email")
          .resolve(ReadAccountSettings, loaded)
          .expect(label("Email"))
          .toHaveAttribute("value", profile.email)
          .expect(label("Confirm your new email"))
          .toBeAbsent()
          .fire(emailForm, "submit", submit({ email: profile.email }))
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a different email address.")
          .fire(emailForm, "submit", submit({ email: next }))
          .expectExact(RequestAccountEmailChange.make({ newEmail: next }))
          .resolve(RequestAccountEmailChange, "unconfirmed")
          .expect(label("Confirm your new email"))
          .toBeAbsent()
          .fire(emailForm, "submit", submit({ email: next }))
          .resolve(RequestAccountEmailChange, "confirmed")
          .expect(label("Confirm your new email"))
          .toHaveAttribute("autocomplete", "one-time-code")
          .fire(emailForm, "submit", submit({ otp: "1" }))
          .expectExact()
          .fire(emailForm, "submit", submit({ otp: "012345" }))
          .expectExact(
            ConfirmAccountEmailChange.make({
              newEmail: next,
              code: Redacted.make("012345")
            })
          )
          .resolve(ConfirmAccountEmailChange, "unconfirmed")
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Could not verify the code. Try again.")
          .fire(button("Cancel"), "click", {})
          .expectExact()
          .expect(label("Email"))
          .toHaveAttribute("value", profile.email)
          .fire(emailForm, "submit", submit({ email: next }))
          .resolve(RequestAccountEmailChange, "confirmed")
          .fire(emailForm, "submit", submit({ otp: "987654" }))
          .resolve(ConfirmAccountEmailChange, "confirmed")
          .expectExact(ReadAccountSettings)
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, email: next }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(label("Email"))
          .toHaveAttribute("value", next)
          .expect(label("Confirm your new email"))
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("switches and signs out by opaque device account ID, and leaves when there is no active session", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system"
        })
        scene
          .expect(HtmlLocator.role("heading", { name: "Manage accounts" }))
          .toHaveText("Manage accounts")
          .resolve(ReadAccountSettings, loaded)
          .expect(button("Sign Out of Example Account"))
          .toHaveText("Sign Out")
          .expect(button("Options for Other Account"))
          .toHaveAttribute("aria-expanded", "false")
          .expect(button("Sign Out of Other Account"))
          .toBeAbsent()
          .childEmit(
            Menu,
            "account:other-id",
            MenuEvents.RequestedOpen({
              reason: "trigger-press",
              triggerId: null
            })
          )
          .expect(HtmlLocator.role("menuitem", { name: "Switch Account" }))
          .toHaveText("Switch Account")
          .expect(HtmlLocator.role("menuitem", { name: "Sign Out" }))
          .toHaveText("Sign Out")
          .childEmit(
            Menu,
            "account:other-id",
            MenuEvents.Picked({ value: "switch" })
          )
          .expectExact(
            SwitchAccountSession.make({ sessionId: other.sessionId })
          )
          .resolve(SwitchAccountSession, "confirmed")
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, name: other.name, email: other.email },
            sessions: [{ ...other, active: true }]
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .expect(label("Name"))
          .toHaveAttribute("value", other.name)
          .fire(button("Sign Out of Other Account"), "click", {})
          .expectExact(
            RemoveAccountSession.make({ sessionId: other.sessionId })
          )
          .resolve(RemoveAccountSession, "confirmed")
          .resolve(ReadAccountSettings, { _tag: "SignedOut" })
          .emitted(AccountSettingsEvent.SignedOut())
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("does not add an account verification action even when an older host supplies its URL", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const props = {
          theme: "system",
          section: "email",
          verifyEmailHref: "/auth/verify-email"
        } as const
        const scene = yield* HtmlScene.make(AccountSettings, props)
        const link = HtmlLocator.role("link", { name: "Verify Email" })
        scene
          .expect(link)
          .toBeAbsent()
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, emailVerified: false }
          })
          .expect(link)
          .toBeAbsent()

        const verifiedScene = yield* HtmlScene.make(AccountSettings, props)
        verifiedScene
          .resolve(ReadAccountSettings, loaded)
          .expect(link)
          .toBeAbsent()
        expect(verifiedScene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("opens the native avatar picker from the menu and applies upload and deletion through profile commands", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          section: "profile"
        })
        const open = MenuEvents.RequestedOpen({
          reason: "trigger-press",
          triggerId: null
        })
        const image = "data:image/png;base64,AAAA"
        const fileInput = HtmlLocator.label("Avatar file")
        scene
          .resolve(ReadAccountSettings, loaded)
          .expect(button("Change avatar"))
          .toHaveAttribute("aria-expanded", "false")
          .childEmit(Menu, "avatar", open)
          .expect(HtmlLocator.role("menuitem", { name: "Delete avatar" }))
          .toHaveAttribute("aria-disabled", "true")
          .childEmit(Menu, "avatar", MenuEvents.Picked({ value: "delete" }))
          .expectExact()
          .childEmit(Menu, "avatar", MenuEvents.Picked({ value: "upload" }))
          .expectExact(HtmlCommand.ShowPicker)
          .resolve(HtmlCommand.ShowPicker, { found: true, opened: true })
          .fire(fileInput, "change", {
            files: [
              new File(["invalid"], "invalid.txt", { type: "text/plain" })
            ]
          })
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Choose a PNG, JPEG, or WebP image up to 5 MB.")
          .fire(fileInput, "change", {
            files: [new File(["fixture"], "image.png", { type: "image/png" })]
          })
          .expectExact(PrepareAccountAvatar)
          .resolve(
            PrepareAccountAvatar,
            AvatarPreparation.Prepared({ image: Redacted.make(image) })
          )
          .expectExact(UpdateAccountProfile.make({ image }))
          .resolve(UpdateAccountProfile, "confirmed")
          .resolve(ReadAccountSettings, {
            ...loaded,
            profile: { ...profile, image }
          })
          .emitted(AccountSettingsEvent.AccountChanged())
          .childEmit(Menu, "avatar", open)
          .childEmit(Menu, "avatar", MenuEvents.Picked({ value: "delete" }))
          .expectExact(UpdateAccountProfile.make({ image: null }))
          .resolve(UpdateAccountProfile, "confirmed")
          .resolve(ReadAccountSettings, loaded)
          .emitted(AccountSettingsEvent.AccountChanged())
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
