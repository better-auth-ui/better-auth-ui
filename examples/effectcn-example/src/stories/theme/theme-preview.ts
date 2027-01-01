import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  themePlugin,
  readThemeOptions
} from "../../components/auth/theme-plugin"
import { Appearance } from "../../components/auth/theme/appearance"
import { UserButton, type UserTheme } from "../../components/user/user-button"
import { renderPreviewCanvas } from "../settings/preview-canvas"

export function renderThemePreview(control: "menu" | "appearance") {
  return renderPreviewCanvas((host) =>
    Effect.gen(function* () {
      const root = document.documentElement
      const previous = root.dataset["mode"]
      const dark = window.matchMedia("(prefers-color-scheme: dark)")
      let theme: UserTheme = "system"
      const paint = () => {
        const system = dark.matches ? "dark" : "light"
        root.dataset["mode"] = theme === "system" ? system : theme
      }
      paint()
      dark.addEventListener("change", paint)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          dark.removeEventListener("change", paint)
          if (previous === undefined) delete root.dataset["mode"]
          else root.dataset["mode"] = previous
        })
      )

      const choose = (next: UserTheme) => {
        theme = next
        paint()
      }
      const settings = AuthSettings.layer({
        authClient: createAuthClient({ baseURL: window.location.origin }),
        plugins: [themePlugin({ getTheme: () => theme, setTheme: choose })]
      })
      if (control === "menu") {
        host.className = "flex justify-center"
        const binding = yield* AuthSettings.pipe(
          Effect.map(readThemeOptions),
          Effect.map(Option.getOrThrow),
          Effect.provide(settings)
        )
        const props = () => ({
          ...binding.props(),
          user: { name: "Jane Doe", email: "jane@example.com" },
          hideSettings: true
        })
        const menu = yield* BrowserHost.mountEffect(UserButton, props(), host, {
          head: false,
          onEmit: ({ theme: next }) => {
            binding.setTheme(next)
            menu.setProps(props())
          }
        })
      } else {
        yield* Appearance(host).pipe(Effect.provide(settings))
      }
    })
  )
}
