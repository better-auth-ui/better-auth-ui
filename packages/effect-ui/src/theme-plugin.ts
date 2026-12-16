import { themeLocalization } from "@better-auth-ui/core/plugins/theme"
import { Record, Schema } from "effect"

export const themeModes = ["system", "light", "dark"] as const
export const ThemeModeValue = Schema.Literals(themeModes)
export type ThemeMode = typeof ThemeModeValue.Type

export const ThemePresentation = Schema.Struct({
  themes: Schema.Array(ThemeModeValue),
  localization: Schema.Struct(
    Record.map(themeLocalization, () => Schema.String)
  )
})
export const defaultThemePresentation: typeof ThemePresentation.Type = {
  themes: themeModes,
  localization: themeLocalization
}
