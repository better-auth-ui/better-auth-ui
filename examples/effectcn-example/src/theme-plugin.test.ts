import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import {
  AccountSettings,
  AccountSettingsEvent
} from "./components/auth/settings/account-settings"
import { UserButton } from "./components/user/user-button"
import { AuthSettings, ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { expect, it, vi } from "vitest"
import {
  readThemeOptions,
  themePlugin,
  type ThemePluginOptions
} from "./components/auth/theme-plugin"

function register(options?: ThemePluginOptions) {
  return AuthSettings.pipe(
    Effect.map(readThemeOptions),
    Effect.provide(
      AuthSettings.layer({
        authClient: createAuthClient({ baseURL: "http://localhost" }),
        plugins: options ? [themePlugin(options)] : []
      })
    ),
    Effect.runSync
  )
}

it("reads live preferences on demand and forwards selections to their owner", () => {
  let theme: "dark" | "light" = "dark"
  const setTheme = vi.fn<ThemePluginOptions["setTheme"]>()
  const binding = Option.getOrThrow(
    register({
      getTheme: () => theme,
      setTheme,
      themes: ["dark", "light"],
      localization: { theme: "Tema", dark: "Oscuro" }
    })
  )
  expect(binding.props()).toStrictEqual({
    theme: "dark",
    themePresentation: {
      themes: ["light", "dark"],
      localization: {
        appearance: "Appearance",
        theme: "Tema",
        system: "System",
        light: "Light",
        dark: "Oscuro"
      }
    }
  })
  binding.setTheme("light")
  expect(setTheme).toHaveBeenCalledExactlyOnceWith("light")
  theme = "light"
  expect(binding.props().theme).toBe("light")
})

it("supports static state, default choices and no registration", () => {
  expect(Option.isNone(register())).toBe(true)
  const setTheme = vi.fn<ThemePluginOptions["setTheme"]>()
  const binding = Option.getOrThrow(register({ theme: "light", setTheme }))
  expect(binding.props().theme).toBe("light")
  expect(binding.props().themePresentation.themes).toStrictEqual([
    "system",
    "light",
    "dark"
  ])
  binding.setTheme("dark")
  expect(setTheme).toHaveBeenCalledExactlyOnceWith("dark")
})

it("presents the same registered choices and translated labels in the actual account and menu controls", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const binding = Option.getOrThrow(
          register({
            theme: "dark",
            setTheme: vi.fn<ThemePluginOptions["setTheme"]>(),
            themes: ["dark", "light"],
            localization: {
              appearance: "Apariencia",
              theme: "Tema",
              dark: "Oscuro",
              light: "Claro"
            }
          })
        )
        const scene = yield* HtmlScene.make(AccountSettings, binding.props())
        scene
          .expect(HtmlLocator.role("heading", { name: "Apariencia" }))
          .toExist()
          .expect(HtmlLocator.role("radiogroup", { name: "Tema" }))
          .toExist()
          .expect(HtmlLocator.role("radio", { name: "System" }))
          .toBeAbsent()
          .expect(HtmlLocator.role("radio", { name: "Oscuro" }))
          .toHaveAttribute("checked", "")
          .keepPending(ReadAccountSettings)
          .fire(HtmlLocator.role("radio", { name: "Claro" }), "change", {
            value: "light",
            checked: true
          })
          .emitted(AccountSettingsEvent.ThemeChanged({ theme: "light" }))
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
        const play = yield* HtmlPlay.make(UserButton, binding.props())
        yield* play.click(HtmlLocator.role("button", { name: "Account" }))
        yield* play
          .expect(HtmlLocator.role("tablist", { name: "Tema" }))
          .toExist()
        yield* play
          .expect(HtmlLocator.role("tab", { name: "System" }))
          .toBeAbsent()
        expect(
          play.root.get(HtmlLocator.role("tab", { name: "Oscuro" })).attrs?.[
            "aria-selected"
          ]
        ).toBe("true")
        yield* play.expect(HtmlLocator.role("tab", { name: "Claro" })).toExist()
      }).pipe(Effect.provide(TestHost.layer()))
    )
  ))
