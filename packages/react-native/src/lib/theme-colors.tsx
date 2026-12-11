import {
  createContext,
  type JSX,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore
} from "react"
import { useColorScheme } from "react-native"

/**
 * Concrete token colors used everywhere the components need styling. React
 * Native has no global CSS, so the library owns its theme as plain JS values
 * (light/dark) and resolves them at runtime — no nativewind / uniwind / babel
 * transform required in the consuming app. Consumers re-theme by wrapping their
 * tree in {@link ThemeProvider} and overriding any token.
 */
export type ThemeColors = {
  accent: string
  accentForeground: string
  surface: string
  surfaceSecondary: string
  foreground: string
  muted: string
  danger: string
  dangerForeground: string
  success: string
  successForeground: string
  warning: string
  border: string
}

export const LIGHT_THEME: ThemeColors = {
  accent: "#2563eb",
  accentForeground: "#ffffff",
  surface: "#ffffff",
  surfaceSecondary: "#f5f5f5",
  foreground: "#171717",
  muted: "#737373",
  danger: "#dc2626",
  dangerForeground: "#ffffff",
  success: "#16a34a",
  successForeground: "#ffffff",
  warning: "#d97706",
  border: "#e5e5e5"
}

export const DARK_THEME: ThemeColors = {
  accent: "#3b82f6",
  accentForeground: "#ffffff",
  surface: "#171717",
  surfaceSecondary: "#1e1e1e",
  foreground: "#fafafa",
  muted: "#a3a3a3",
  danger: "#ef4444",
  dangerForeground: "#ffffff",
  success: "#16a34a",
  successForeground: "#ffffff",
  warning: "#d97706",
  border: "#2c2c2c"
}

export type ThemeColorName = keyof ThemeColors

type ThemeContextValue = {
  light?: Partial<ThemeColors> | undefined
  dark?: Partial<ThemeColors> | undefined
  /** Force a scheme; defaults to following the OS via `useColorScheme`. */
  scheme?: "light" | "dark" | undefined
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

/**
 * Optional theme override. Wrap your app to re-theme any token (e.g. the brand
 * `accent`) or force a color scheme. Entirely optional — without it the
 * components follow the OS light/dark defaults.
 */
export function ThemeProvider({
  light,
  dark,
  scheme,
  children
}: ThemeContextValue & { children: ReactNode }): JSX.Element {
  const value = useMemo(() => ({ light, dark, scheme }), [light, dark, scheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/**
 * Global theme preference store (`system` | `light` | `dark`). Backs the
 * built-in Appearance toggle without requiring a provider — it's a tiny
 * observable read via `useSyncExternalStore`. Default `system` follows the OS.
 */
export type ThemePreference = "system" | "light" | "dark"
export const THEME_OPTIONS: ThemePreference[] = ["system", "light", "dark"]

let currentPreference: ThemePreference = "system"
const listeners = new Set<() => void>()

function subscribePreference(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function getPreference() {
  return currentPreference
}

/** Set the global theme preference (drives every component's colors). */
export function setThemePreference(preference: ThemePreference): void {
  if (preference === currentPreference) return
  currentPreference = preference
  for (const listener of listeners) listener()
}

/** `{ theme, setTheme, themes }` for a theme toggle (matches `useTheme` shape). */
export function useThemePreference() {
  const theme = useSyncExternalStore(
    subscribePreference,
    getPreference,
    getPreference
  )
  return {
    theme,
    setTheme: (next: string): void => {
      const preference = THEME_OPTIONS.find((option) => option === next)
      if (preference) setThemePreference(preference)
    },
    themes: THEME_OPTIONS as string[]
  }
}

/** Returns the active (light/dark) concrete token colors, honoring any override. */
export function useThemeColors(): ThemeColors {
  const systemScheme = useColorScheme()
  const preference = useSyncExternalStore(
    subscribePreference,
    getPreference,
    getPreference
  )
  const override = useContext(ThemeContext)

  const resolved =
    preference === "system"
      ? systemScheme === "dark"
        ? "dark"
        : "light"
      : preference
  const scheme = override?.scheme ?? resolved

  return useMemo(() => {
    const base = scheme === "dark" ? DARK_THEME : LIGHT_THEME
    const ov = scheme === "dark" ? override?.dark : override?.light
    return ov ? { ...base, ...ov } : base
  }, [scheme, override])
}

/** Convenience: a single token color for the active scheme. */
export function useThemeColor(name: ThemeColorName): string {
  return useThemeColors()[name]
}
