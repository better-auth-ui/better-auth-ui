import { localization } from "@better-auth-ui/core"
import { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { Cause, Effect, Layer, Redacted } from "effect"
import { MessageLog } from "effect/ui"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { PasskeysEnabled } from "./components/auth/security-passkeys/passkeys"
import { AccountSettings } from "./components/auth/settings/account-settings"
import { Settings } from "./components/auth/settings/settings"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import {
  ActiveSessions,
  ActiveSessionsEvent
} from "./components/auth/settings/security/active-sessions"
import {
  ChangePassword,
  ChangePasswordEvent
} from "./components/auth/settings/security/change-password"
import {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  ReadSecurityAccounts,
  ReadSecuritySessions,
  RequestSecurityPasswordReset,
  RevokeSecuritySession,
  RevokeSecuritySessions,
  UnlinkSecurityAccount
} from "./components/auth/settings/security/commands"
import { LinkedAccounts } from "./components/auth/settings/security/linked-accounts"
import { ObservePasswordValidation } from "./components/auth/settings/security/password-validation"
import {
  DeleteEnabled,
  makeSecuritySettings,
  SecuritySettings,
  SecuritySettingsEvent
} from "./components/auth/settings/security/security-settings"

const button = (name: string) => HtmlLocator.role("button", { name })
const link = (name: string) => HtmlLocator.role("link", { name })
const unlinkGitHub = button("Unlink GitHub")
const text = (value: string) => Locator.text(value, { exact: true })
const label = (name: string) => HtmlLocator.label(name, { exact: true })
const submit = (fields: Record<string, string>) => ({
  fields,
  entries: Object.entries(fields)
})
const email = Redacted.make("security@example.test")
const github = {
  id: "github-id",
  providerId: "github",
  displayName: "local-user"
}
const credential = { id: "credential-id", providerId: "credential" }
const accounts = {
  _tag: "Loaded",
  email,
  accounts: [credential, github]
} as const
const mobile = {
  id: "other-id",
  current: false,
  browser: "Firefox",
  os: "Android",
  mobile: true,
  createdLabel: "yesterday"
}
const current = {
  id: "current-id",
  current: true,
  browser: "Chrome",
  os: "Linux",
  mobile: false,
  createdLabel: "today"
}
const sessions = { _tag: "Loaded", sessions: [mobile, current] } as const

it("mounts SecuritySettings as the runtime root and initializes all base cards", () => {
  const log = MessageLog.makeMemory()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SecuritySettings, {
          emailAndPassword: { enabled: true, strengthMeter: false },
          socialProviders: [{ id: "github" }]
        })
        const failures = log.entries().flatMap((entry) => {
          const { _tag: tag } = entry
          return tag === "Failed" && entry.name === "SecuritySettings"
            ? [Cause.pretty(entry.cause).split("\n")[0]]
            : []
        })
        expect(failures).toStrictEqual([])
        yield* play.expect(label("Current password")).toExist()
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Linked accounts" }))
          .toExist()
        yield* play.expect(text("Current session")).toExist()

        const WithPlugins = makeSecuritySettings((h) =>
          h.h2.children("Plugin card")
        )
        const withPlugins = yield* HtmlPlay.make(WithPlugins, {
          emailAndPassword: { enabled: false },
          socialProviders: [{ id: "github" }]
        })
        expect(
          withPlugins.root
            .all(HtmlLocator.role("heading"))
            .map((node) => Locator.textOf(node))
        ).toStrictEqual(["Linked accounts", "Active sessions", "Plugin card"])
      }).pipe(
        Effect.provideService(MessageLog.MessageLog, log),
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            ReadSecurityAccounts.toLayer(() => Effect.succeed(accounts)),
            ReadSecuritySessions.toLayer(() => Effect.succeed(sessions)),
            ChangeSecurityPassword.toLayer(() =>
              Effect.die("Unexpected password change")
            ),
            RequestSecurityPasswordReset.toLayer(() =>
              Effect.die("Unexpected reset")
            ),
            LinkSecurityAccount.toLayer(() => Effect.die("Unexpected link")),
            UnlinkSecurityAccount.toLayer(() =>
              Effect.die("Unexpected unlink")
            ),
            RevokeSecuritySession.toLayer(() =>
              Effect.die("Unexpected revoke")
            ),
            RevokeSecuritySessions.toLayer(() =>
              Effect.die("Unexpected bulk revoke")
            )
          )
        )
      )
    )
  )
})

it("adds only opt-in Security navigation to the existing Account surfaces", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const account = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          accountHref: "/settings/account"
        })
        account
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Account"))
          .toHaveAttribute("aria-current", "page")
          .expect(link("Security"))
          .toBeAbsent()
        const props = {
          theme: "system",
          accountHref: "/settings/account",
          securityHref: "/settings/security"
        } as const
        const withSecurity = yield* HtmlScene.make(AccountSettings, props)
        withSecurity
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Account"))
          .toHaveAttribute("aria-current", "page")
          .expect(link("Security"))
          .toHaveAttribute("href", "/settings/security")
        const settings = yield* HtmlScene.make(Settings, props)
        settings
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Security"))
          .toHaveAttribute("href", "/settings/security")
        const hidden = yield* HtmlScene.make(Settings, {
          ...props,
          hideNav: true
        })
        hidden
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Security"))
          .toBeAbsent()
        expect(hidden.current.emitted).toStrictEqual([])
      })
    )
  ))

it("composes only configured cards, preserves Account navigation, and refreshes sessions after a password change", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const disabled = yield* HtmlScene.make(SecuritySettings, {
          emailAndPassword: { enabled: false },
          accountHref: "/settings/account",
          securityHref: "/settings/security"
        })
        disabled
          .resolve(DeleteEnabled, false)
          .resolve(PasskeysEnabled, false)
          .expect(link("Account"))
          .toHaveAttribute("href", "/settings/account")
          .expect(link("Security"))
          .toHaveAttribute("aria-current", "page")
        expect(
          Scene.children(disabled.current.view()).map(({ key }) => key)
        ).toStrictEqual(["sessions:0"])
        expect(
          Scene.children(disabled.current.view(), ActiveSessions)
        ).toHaveLength(1)
        const scene = yield* HtmlScene.make(SecuritySettings, {
          emailAndPassword: { enabled: true, confirmPassword: false },
          socialProviders: [{ id: "github" }]
        })
        scene.resolve(DeleteEnabled, false).resolve(PasskeysEnabled, false)
        expect(
          Scene.children(scene.current.view()).map(({ key }) => key)
        ).toStrictEqual(["password", "accounts", "sessions:0"])
        expect(
          Scene.children(scene.current.view(), LinkedAccounts)
        ).toHaveLength(1)
        scene
          .childEmit(
            ChangePassword,
            "password",
            ChangePasswordEvent.PasswordChanged()
          )
          .expectExact()
        expect(
          Scene.children(scene.current.view(), ActiveSessions).map(
            ({ key }) => key
          )
        ).toStrictEqual(["sessions:1"])
        scene
          .childEmit(
            ChangePassword,
            "password",
            ChangePasswordEvent.PasswordResetCodeSent({ email })
          )
          .emitted(SecuritySettingsEvent.PasswordResetCodeSent({ email }))
        scene
          .childEmit(
            ActiveSessions,
            "sessions:1",
            ActiveSessionsEvent.SignedOut()
          )
          .emitted(SecuritySettingsEvent.SignedOut())
      })
    )
  ))

it("validates and independently toggles credential fields, redacts submission, and clears after acknowledgement", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ChangePassword, {
          confirmPassword: true,
          minPasswordLength: 8,
          maxPasswordLength: 16
        })
        const form = HtmlLocator.role("form", { name: "Change password" })
        const next = "synthetic-new"
        scene
          .expect(button("Update password"))
          .toBeDisabled()
          .resolve(ReadSecurityAccounts, accounts)
          .expect(label("Current password"))
          .toHaveAttribute("autocomplete", "current-password")
          .expect(label("New password"))
          .toHaveAttribute("autocomplete", "new-password")
          .expect(label("Confirm password"))
          .toHaveAttribute("type", "password")
          .expectMount(
            ObservePasswordValidation({
              policy: { confirmPassword: true, minLength: 8, maxLength: 16 }
            })
          )
          .expectMount(
            ObservePasswordStrength({ copy: localization.auth, minLength: 8 })
          )
          .fire(button("Show password: Current password"), "click", {})
          .expect(label("Current password"))
          .toHaveAttribute("type", "text")
          .expect(label("New password"))
          .toHaveAttribute("type", "password")
          .fire(button("Show password: New password"), "click", {})
          .expect(label("Confirm password"))
          .toHaveAttribute("type", "password")
          .fire(button("Show password: Confirm password"), "click", {})
          .expect(label("Confirm password"))
          .toHaveAttribute("type", "text")
          .expect(label("New password"))
          .toHaveAttribute("type", "text")
          .fire(
            form,
            "submit",
            submit({
              newPassword: "short",
              confirmPassword: "too-long-to-be-valid"
            })
          )
          .expectExact()
          .expect(text("This field is required"))
          .toExist()
          .expect(text("Must be at least 8 characters"))
          .toExist()
          .expect(text("Must be at most 16 characters"))
          .toExist()
          .fire(
            form,
            "submit",
            submit({
              currentPassword: "synthetic-old",
              newPassword: next,
              confirmPassword: "non-matching"
            })
          )
          .expectExact()
          .expect(text("Passwords do not match"))
          .toExist()
          .fire(
            form,
            "submit",
            submit({
              currentPassword: "synthetic-old",
              newPassword: next,
              confirmPassword: next
            })
          )
          .expectExact(
            ChangeSecurityPassword.make({
              currentPassword: Redacted.make("synthetic-old"),
              newPassword: Redacted.make(next),
              revokeOtherSessions: true
            })
          )
          .expect(button("Update password"))
          .toBeDisabled()
          .resolve(ChangeSecurityPassword, "compromised")
          .expect(label("New password"))
          .toHaveAttribute("aria-invalid", "true")
          .fire(
            form,
            "submit",
            submit({
              currentPassword: "synthetic-old",
              newPassword: next,
              confirmPassword: next
            })
          )
          .resolve(ChangeSecurityPassword, "confirmed")
          .emitted(ChangePasswordEvent.PasswordChanged())
          .expect(text("Password changed successfully"))
          .toExist()
          .expect(label("Current password"))
          .toHaveAttribute("type", "password")
          .expectMount(
            ObservePasswordValidation({
              policy: { confirmPassword: true, minLength: 8, maxLength: 16 }
            })
          )
          .expectMount(
            ObservePasswordStrength({ copy: localization.auth, minLength: 8 })
          )
        expect(JSON.stringify(scene.current)).not.toContain(next)
      })
    )
  ))

it("omits the optional password confirmation and strength meter when disabled", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ChangePassword, {
          confirmPassword: false,
          strengthMeter: false
        })
        scene
          .resolve(ReadSecurityAccounts, accounts)
          .expectMount(
            ObservePasswordValidation({
              policy: { confirmPassword: false, minLength: 8, maxLength: 128 }
            })
          )
          .expect(label("Confirm password"))
          .toBeAbsent()
          .expect(Locator.attr("data-slot", "password-strength-meter"))
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("redacts synthetic password values in the encoded Effect UI history", () => {
  const log = MessageLog.makeMemory()
  const currentPassword = "synthetic-current-for-history"
  const newPassword = "synthetic-new-for-history"
  const confirmation = "synthetic-rejected-for-history"
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ChangePassword, {
          confirmPassword: true,
          strengthMeter: false
        })
        const form = HtmlLocator.role("form", { name: "Change password" })
        yield* play.fire(
          form,
          "submit",
          submit({
            currentPassword,
            newPassword,
            confirmPassword: confirmation
          })
        )
        yield* play.fire(
          form,
          "submit",
          submit({ currentPassword, newPassword, confirmPassword: newPassword })
        )
        expect(play.root.emitted).toStrictEqual([
          ChangePasswordEvent.PasswordChanged()
        ])
        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          log.entries().map((entry) => encoder.encode(entry))
        )
        expect(history).toContain('"~redacted":true')
        for (const password of [currentPassword, newPassword, confirmation])
          expect(history).not.toContain(password)
      }).pipe(
        Effect.provideService(MessageLog.MessageLog, log),
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            ReadSecurityAccounts.toLayer(() => Effect.succeed(accounts)),
            ChangeSecurityPassword.toLayer(() => Effect.succeed("confirmed")),
            RequestSecurityPasswordReset.toLayer(() =>
              Effect.die("Unexpected reset")
            )
          )
        )
      )
    )
  )
})

it("uses the configured reset flow for a social-only account and emits OTP completion only on confirmation", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ChangePassword, {
          passwordReset: "otp"
        })
        scene
          .resolve(ReadSecurityAccounts, { ...accounts, accounts: [github] })
          .expect(label("Current password"))
          .toBeAbsent()
          .expect(button("Send code"))
          .toExist()
          .fire(button("Send code"), "click", {})
          .expectExact(RequestSecurityPasswordReset.make({ method: "otp" }))
          .resolve(RequestSecurityPasswordReset, "unconfirmed")
          .expect(button("Send code"))
          .toExist()
          .fire(button("Send code"), "click", {})
          .resolve(RequestSecurityPasswordReset, "confirmed")
          .emitted(ChangePasswordEvent.PasswordResetCodeSent({ email }))
        const linkScene = yield* HtmlScene.make(ChangePassword, {})
        linkScene
          .resolve(ReadSecurityAccounts, { ...accounts, accounts: [github] })
          .fire(button("Send reset link"), "click", {})
          .expectExact(RequestSecurityPasswordReset.make({ method: "link" }))
          .resolve(RequestSecurityPasswordReset, "confirmed")
          .expect(HtmlLocator.role("status"))
          .toHaveText("We sent a password reset link to security@example.test")
        expect(linkScene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("guards the last identity, respects provider policy, reports blocked linking, and refreshes after confirmed unlink", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(LinkedAccounts, {
          socialProviders: [{ id: "github" }, { id: "google" }],
          multipleAccountsPerProvider: false,
          reauthenticateHref: "/auth/reauthenticate"
        })
        scene
          .resolve(ReadSecurityAccounts, { ...accounts, accounts: [github] })
          .expect(unlinkGitHub)
          .toBeDisabled()
          .expect(button("Link your GitHub account"))
          .toBeAbsent()
          .fire(button("Link your Google account"), "click", {})
          .expectExact(LinkSecurityAccount.make({ providerId: "google" }))
          .resolve(LinkSecurityAccount, "unavailable")
          .expect(HtmlLocator.role("alert"))
          .toExist()
        const linked = yield* HtmlScene.make(LinkedAccounts, {
          socialProviders: [{ id: "github" }],
          allowUnlinkingAllAccounts: true,
          reauthenticateHref: "/auth/reauthenticate"
        })
        linked
          .resolve(ReadSecurityAccounts, { ...accounts, accounts: [github] })
          .fire(unlinkGitHub, "click", {})
          .expectExact(UnlinkSecurityAccount.make({ id: github.id }))
          .resolve(UnlinkSecurityAccount, "reauthentication-required")
          .expect(link("Sign in again"))
          .toHaveAttribute("href", "/auth/reauthenticate")
          .fire(button("Cancel"), "click", {})
          .fire(unlinkGitHub, "click", {})
          .resolve(UnlinkSecurityAccount, "confirmed")
          .expectExact(ReadSecurityAccounts)
          .resolve(ReadSecurityAccounts, { ...accounts, accounts: [] })
          .expect(unlinkGitHub)
          .toBeAbsent()
          .expect(button("Link your GitHub account"))
          .toExist()
        expect(linked.current.emitted).toStrictEqual([])
      })
    )
  ))

it("distinguishes current and remote sessions, requires bulk confirmation, and signals confirmed revoke-all", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ActiveSessions, {
          signOutHref: "/auth/sign-out"
        })
        scene
          .resolve(ReadSecuritySessions, sessions)
          .expect(link("Sign Out"))
          .toHaveAttribute("href", "/auth/sign-out")
          .expect(text("Current session"))
          .toExist()
          .expect(text("Firefox, Android"))
          .toExist()
          .fire(button("Revoke session"), "click", {})
          .expectExact(RevokeSecuritySession.make({ id: mobile.id }))
          .resolve(RevokeSecuritySession, "confirmed")
          .expectExact(ReadSecuritySessions)
          .resolve(ReadSecuritySessions, { ...sessions, sessions: [current] })
          .expect(button("Sign out other devices"))
          .toBeDisabled()
          .fire(button("Sign out everywhere"), "click", {})
          .expectExact()
          .expect(
            HtmlLocator.role("alertdialog", { name: "Sign out everywhere" })
          )
          .toExist()
          .fire(button("Cancel"), "click", {})
          .expectExact()
          .expect(
            HtmlLocator.role("alertdialog", { name: "Sign out everywhere" })
          )
          .toBeAbsent()
          .fire(button("Sign out everywhere"), "click", {})
          .fire(button("Confirm sign out everywhere"), "click", {})
          .expectExact(RevokeSecuritySessions.make({ scope: "all" }))
          .resolve(RevokeSecuritySessions, "confirmed")
          .emitted(ActiveSessionsEvent.SignedOut())
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("confirms remote-only bulk revocation, keeps failures retryable, and preserves the current session", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ActiveSessions, {
          signOutHref: "/auth/sign-out"
        })
        const confirm = button("Confirm sign out other devices")
        scene
          .resolve(ReadSecuritySessions, sessions)
          .fire(button("Sign out other devices"), "click", {})
          .expectExact()
          .expect(
            HtmlLocator.role("alertdialog", { name: "Sign out other devices" })
          )
          .toExist()
          .expect(text("This signs you out on every device except this one."))
          .toExist()
          .fire(confirm, "click", {})
          .expectExact(RevokeSecuritySessions.make({ scope: "other" }))
          .resolve(RevokeSecuritySessions, "unconfirmed")
          .expect(HtmlLocator.role("alert"))
          .toExist()
          .fire(confirm, "click", {})
          .expectExact(RevokeSecuritySessions.make({ scope: "other" }))
          .resolve(RevokeSecuritySessions, "confirmed")
          .expectExact(ReadSecuritySessions)
          .resolve(ReadSecuritySessions, { ...sessions, sessions: [current] })
          .expect(text("Current session"))
          .toExist()
          .expect(button("Revoke session"))
          .toBeAbsent()
          .expect(HtmlLocator.role("status"))
          .toHaveText("Other devices signed out successfully")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("offers reauthentication instead of session actions when a fresh session is required", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ActiveSessions, {
          reauthenticateHref: "/auth/reauthenticate"
        })
        scene
          .resolve(ReadSecuritySessions, { _tag: "ReauthenticationRequired" })
          .expect(link("Sign in again"))
          .toHaveAttribute("href", "/auth/reauthenticate")
          .expect(button("Sign out everywhere"))
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
