import { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { expect, it } from "vitest"
import {
  AccountSettings,
  AccountSettingsEvent
} from "./components/auth/settings/account-settings"

const theme = (name: string) => HtmlLocator.role("radio", { name })

it("keeps Appearance available while loading and requests a change through the host theme event", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AccountSettings, {
          theme: "system"
        })

        scene
          .expect(HtmlLocator.role("radiogroup", { name: "Theme" }))
          .toHaveAttribute("aria-label", "Theme")
          .expect(theme("System"))
          .toHaveAttribute("checked", "")
          .expect(theme("Light"))
          .toHaveAttribute("type", "radio")
          .expect(theme("Dark"))
          .toHaveAttribute("type", "radio")
          .keepPending(ReadAccountSettings)
          .fire(theme("Dark"), "change", { value: "dark", checked: true })
          .emitted(AccountSettingsEvent.ThemeChanged({ theme: "dark" }))
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
