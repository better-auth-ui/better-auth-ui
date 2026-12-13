import {
  AuthSettings,
  ReadAccountSettings,
  type SwitchAccountSession,
  type RemoveAccountSession,
  accountSettingsLayer
} from "@better-auth-ui/effect-ui"
import { createExampleClient, exampleAuthRoot } from "./two-factor-root"
import { Effect, Layer, Option } from "effect"
import { HtmlLocator, HtmlScene, HtmlPlay } from "effect/ui/html/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import type { Component } from "effect/ui"
import { expect, expectTypeOf, it } from "vitest"
import {
  ManageAccounts,
  SwitchAccountSubmenu,
  multiSessionPlugin,
  readMultiSessionOptions
} from "./components/auth/multi-session-plugin"
import {
  AccountSettings,
  AccountSettingsEvent
} from "./components/auth/settings/account-settings"

const profile = {
  name: "Ada",
  email: "ada@example.test",
  image: null,
  username: null,
  emailVerified: true
}
const active = { ...profile, sessionId: "active-id", active: true }
const other = {
  name: "Grace",
  email: "grace@example.test",
  image: null,
  sessionId: "other-id",
  active: false
}
const loaded = { _tag: "Loaded", profile, sessions: [other, active] } as const
const open = MenuEvents.RequestedOpen({
  reason: "trigger-press",
  triggerId: null
})
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const button = (name: string) => HtmlLocator.role("button", { name })

it("resolves opt-in localized components and leaves legacy settings configurable", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const authClient = createExampleClient()
        const absent = yield* AuthSettings.pipe(
          Effect.provide(AuthSettings.layer({ authClient }))
        )
        expect(readMultiSessionOptions(absent)).toStrictEqual(Option.none())
        const settings = yield* AuthSettings.pipe(
          Effect.provide(
            AuthSettings.layer({
              authClient,
              plugins: [
                multiSessionPlugin({
                  localization: {
                    manageAccounts: "My accounts",
                    switchAccount: "Choose"
                  }
                })
              ]
            })
          )
        )
        const binding = Option.getOrThrow(readMultiSessionOptions(settings))
        expect(binding.localization).toMatchObject({
          manageAccounts: "My accounts",
          switchAccount: "Choose",
          addAccount: "Add Account"
        })
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          multiSession: binding.localization
        })
        scene
          .resolve(ReadAccountSettings, loaded)
          .expect(HtmlLocator.role("heading", { name: "My accounts" }))
          .toExist()
          .childEmit(Menu, "account:other-id", open)
          .expect(item("Choose"))
          .toExist()
        const hiddenScene = yield* HtmlScene.make(AccountSettings, {
          theme: "system",
          multiSession: binding.localization,
          showManageAccounts: false
        })
        hiddenScene
          .resolve(ReadAccountSettings, loaded)
          .expect(HtmlLocator.role("heading", { name: "My accounts" }))
          .toBeAbsent()
      })
    )
  ))

it("hides standalone surfaces without registration and resolves localized labels from AuthSettings", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        for (const enabled of [false, true]) {
          const { calls, layer } = fixture()
          const settings = AuthSettings.layer({
            authClient: createExampleClient(),
            plugins: enabled
              ? [
                  multiSessionPlugin({
                    localization: {
                      manageAccounts: "Devices",
                      switchAccount: "Change login"
                    }
                  })
                ]
              : []
          })
          const services = Layer.merge(layer, settings)
          const cardPlay = yield* HtmlPlay.make(ManageAccounts, {}).pipe(
            Effect.provide(services)
          )
          const switchPlay = yield* HtmlPlay.make(
            SwitchAccountSubmenu,
            {}
          ).pipe(Effect.provide(services))
          if (enabled) {
            yield* cardPlay
              .expect(HtmlLocator.role("heading", { name: "Devices" }))
              .toExist()
            yield* switchPlay.expect(button("Change login")).toExist()
          } else {
            yield* cardPlay.expect(HtmlLocator.role("heading")).toBeAbsent()
            yield* switchPlay.expect(HtmlLocator.role("button")).toBeAbsent()
          }
          expect(calls).toStrictEqual(
            enabled ? ["GET /api/auth/account-settings"] : []
          )
        }
      }).pipe(Effect.provide(TestHost.layer()))
    )
  ))

function fixture() {
  const calls: string[] = []
  let signedOut = false
  let removed = false
  const layer = accountSettingsLayer((path, init) => {
    const body = typeof init.body === "string" ? ` ${init.body}` : ""
    calls.push(`${init.method} ${path}${body}`)
    if (init.method === "GET")
      return Promise.resolve(
        signedOut
          ? new Response(null, { status: 401 })
          : Response.json({
              ...loaded,
              sessions: removed ? [active] : loaded.sessions
            })
      )
    if (path.endsWith("/remove")) {
      removed = true
      signedOut = init.body === JSON.stringify({ sessionId: active.sessionId })
    }
    return Promise.resolve(Response.json({ confirmed: true }))
  })
  return {
    calls,
    layer,
    registered: Layer.merge(
      layer,
      AuthSettings.layer({
        authClient: createExampleClient(),
        plugins: [multiSessionPlugin()]
      })
    )
  }
}

it("requires only session services for both account card entry points", () => {
  const binding = Option.getOrThrow(
    readMultiSessionOptions({ plugins: [multiSessionPlugin()] })
  )
  type Services =
    | ReadAccountSettings
    | SwitchAccountSession
    | RemoveAccountSession
  expectTypeOf<
    Component.Requirements<typeof ManageAccounts>
  >().toEqualTypeOf<Services>()
  expectTypeOf<
    Component.Requirements<typeof binding.ManageAccounts>
  >().toEqualTypeOf<Services>()
})

it("manages device accounts without rendering profile forms and refreshes on revoke", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { calls, registered: layer } = fixture()
        const play = yield* HtmlPlay.make(ManageAccounts, {
          className: "devices"
        }).pipe(Effect.provide(layer))
        yield* play
          .expect(Locator.className("devices"))
          .toHaveAttribute("data-slot", "card")
        yield* play.expect(HtmlLocator.role("form")).toBeAbsent()
        yield* play.click(button("Options for Grace"))
        yield* play.click(item("Sign Out"))
        yield* play.expect(button("Options for Grace")).toBeAbsent()
        yield* play.click(button("Sign Out of Ada"))
        expect(calls).toStrictEqual([
          "GET /api/auth/account-settings",
          'POST /api/auth/account-settings/sessions/remove {"sessionId":"other-id"}',
          "GET /api/auth/account-settings",
          'POST /api/auth/account-settings/sessions/remove {"sessionId":"active-id"}',
          "GET /api/auth/account-settings"
        ])
        expect(play.root.emitted).toStrictEqual([
          AccountSettingsEvent.AccountChanged(),
          AccountSettingsEvent.SignedOut()
        ])
      }).pipe(Effect.provide(TestHost.layer()))
    )
  ))

it("defers session reads, links Add Account and switches only inactive sessions", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { calls, registered: layer } = fixture()
        const play = yield* HtmlPlay.make(SwitchAccountSubmenu, {
          className: "switcher"
        }).pipe(Effect.provide(layer))
        yield* play.expect(Locator.className("switcher")).toExist()
        expect(calls).toStrictEqual([])
        yield* play.click(button("Switch Account"))
        yield* play
          .expect(item("Add Account"))
          .toHaveAttribute("href", "/auth/sign-in")
        yield* play
          .expect(HtmlLocator.role("menuitem", { name: /Ada/u }))
          .toHaveAttribute("aria-disabled", "true")
        yield* play.click(HtmlLocator.role("menuitem", { name: /Grace/u }))
        expect(calls).toStrictEqual([
          "GET /api/auth/account-settings",
          'POST /api/auth/account-settings/sessions/switch {"sessionId":"other-id"}'
        ])
        expect(play.root.emitted).toStrictEqual([
          AccountSettingsEvent.AccountChanged()
        ])
      }).pipe(Effect.provide(TestHost.layer()))
    )
  ))

it.each(["icon", "default"] as const)(
  "honors the example's per-root opt-in for the %s launcher",
  (size) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = createExampleClient()
          const root = (dataset: DOMStringMap) =>
            exampleAuthRoot({ dataset } as HTMLElement, client)
          expect(root({}).multiSession).toBeUndefined()
          expect(
            root({ multiSessionPlugin: "false" }).multiSession
          ).toBeUndefined()
          const binding = root({ multiSessionPlugin: "{}" }).multiSession
          if (!binding) throw new Error("Missing enabled binding")
          const { calls, layer } = fixture()
          const guestPlay = yield* HtmlPlay.make(binding.UserButton, {
            size,
            signInHref: "/login"
          }).pipe(Effect.provide(layer))
          yield* guestPlay.click(button("Account"))
          yield* guestPlay.expect(item("Switch Account")).toBeAbsent()
          yield* guestPlay
            .expect(item("Sign In"))
            .toHaveAttribute("href", "/login")
          const play = yield* HtmlPlay.make(binding.UserButton, {
            size,
            user: profile
          }).pipe(Effect.provide(layer))
          yield* play.click(button("Account"))
          yield* play.expect(item("Switch Account")).toExist()
          expect(calls).toStrictEqual([])
          if (size === "icon") {
            yield* play.fire(item("Switch Account"), "click", {
              pointerType: "touch",
              button: 0
            })
          } else {
            yield* play.click(item("Switch Account"))
          }
          yield* play
            .expect(item("Add Account"))
            .toHaveAttribute("href", "/auth/sign-in")
          expect(calls).toStrictEqual(["GET /api/auth/account-settings"])
        }).pipe(Effect.provide(TestHost.layer()))
      )
    )
)

it("composes a localized authenticated submenu alongside Settings, Theme and Sign Out", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { calls, layer } = fixture()
        const binding = Option.getOrThrow(
          readMultiSessionOptions({
            plugins: [
              multiSessionPlugin({
                localization: { switchAccount: "Choose", addAccount: "Another" }
              })
            ]
          })
        )
        const play = yield* HtmlPlay.make(binding.UserButton, {
          user: profile,
          theme: "system",
          settingsHref: "/settings/account",
          signOutHref: "/auth/sign-out",
          signInHref: "/login"
        }).pipe(Effect.provide(layer))
        yield* play.click(button("Account"))
        yield* play.expect(item("Settings")).toExist()
        yield* play.expect(item("Sign Out")).toExist()
        yield* play
          .expect(HtmlLocator.role("menuitem", { name: /Theme/u }))
          .toExist()
        expect(calls).toStrictEqual([])
        yield* play.keydown(item("Choose"), "ArrowRight")
        yield* play.expect(item("Another")).toHaveAttribute("href", "/login")
        expect(
          play.root.get(HtmlLocator.role("menuitem", { name: /Ada/u })).attrs?.[
            "data-highlighted"
          ]
        ).toBeDefined()
        yield* play.click(HtmlLocator.role("menuitem", { name: /Grace/u }))
        yield* play
          .expect(button("Account"))
          .toHaveAttribute("aria-expanded", "false")
        expect(calls).toStrictEqual([
          "GET /api/auth/account-settings",
          'POST /api/auth/account-settings/sessions/switch {"sessionId":"other-id"}'
        ])
        expect(play.root.emitted).toStrictEqual([
          AccountSettingsEvent.AccountChanged()
        ])
      }).pipe(Effect.provide(TestHost.layer()))
    )
  ))
