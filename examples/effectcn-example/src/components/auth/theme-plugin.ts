import { createAuthPlugin } from "@better-auth-ui/core"
import {
  themeLocalization,
  type ThemeLocalization
} from "@better-auth-ui/core/plugins/theme"
import {
  type AuthSettings,
  type ThemeMode,
  ThemePresentation,
  themeModes
} from "@better-auth-ui/effect-ui"
import { Array, Option, Schema } from "effect"

export type ThemePluginOptions = {
  localization?: Partial<ThemeLocalization>
  themes?: readonly ThemeMode[]
  setTheme: (theme: ThemeMode) => void
} & (
  | { getTheme: () => ThemeMode; theme?: never }
  | { theme: ThemeMode; getTheme?: never }
)

export const themePlugin = createAuthPlugin(
  "theme",
  (options: ThemePluginOptions) => ({
    localization: { ...themeLocalization, ...options.localization },
    themes: themeModes.filter(
      (mode) => !options.themes || options.themes.includes(mode)
    ),
    getTheme: options.getTheme ?? (() => options.theme),
    setTheme: options.setTheme
  })
)

const resolved = Schema.Struct({
  ...ThemePresentation.fields,
  getTheme: Schema.declare(
    (value): value is () => ThemeMode => typeof value === "function"
  ),
  setTheme: Schema.declare(
    (value): value is (theme: ThemeMode) => void => typeof value === "function"
  )
})

export type ThemeBinding = Option.Option.Value<
  ReturnType<typeof readThemeOptions>
>

export function readThemeOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
) {
  return Array.findFirst(
    settings.plugins,
    (plugin) => plugin.id === themePlugin.id
  ).pipe(
    Option.map(Schema.decodeUnknownSync(resolved)),
    Option.map(({ getTheme, setTheme, themes, localization }) => ({
      props: () => ({
        theme: getTheme(),
        themePresentation: { themes, localization }
      }),
      setTheme
    }))
  )
}
