import { describe, expect, it } from "vitest"
import type { ThemeColors } from "../src/lib/theme-colors"
import { tw } from "../src/lib/tw"

// Local fixtures rather than the exported themes: `theme-colors` pulls in the
// React Native runtime (`useColorScheme`), while `tw` itself is pure and needs
// only a palette, so this keeps the resolver under a plain unit test.
const LIGHT_THEME: ThemeColors = {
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

const DARK_THEME: ThemeColors = { ...LIGHT_THEME, surface: "#0a0a0a" }

/**
 * `tw` is the styling foundation of this package: it resolves the class strings
 * the components author with into plain React Native styles, so consuming apps
 * need no nativewind / uniwind / babel transform.
 */
describe("tw", () => {
  it("returns an empty style for no class", () => {
    expect(tw(undefined, LIGHT_THEME)).toStrictEqual({})
    expect(tw("", LIGHT_THEME)).toStrictEqual({})
  })

  it("resolves fixed layout utilities", () => {
    expect(
      tw("flex-row items-center justify-between", LIGHT_THEME)
    ).toStrictEqual({
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between"
    })
  })

  it("applies the 4px spacing scale", () => {
    expect(tw("gap-2 px-4 py-1.5", LIGHT_THEME)).toMatchObject({
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 6
    })
  })

  it("supports negative, fractional, full and px spacing", () => {
    expect(tw("-mx-4", LIGHT_THEME)).toStrictEqual({ marginHorizontal: -16 })
    expect(tw("w-1/2", LIGHT_THEME)).toStrictEqual({ width: "50%" })
    expect(tw("w-full", LIGHT_THEME)).toStrictEqual({ width: "100%" })
    expect(tw("h-px", LIGHT_THEME)).toStrictEqual({ height: 1 })
  })

  it("resolves arbitrary px and percent lengths", () => {
    expect(tw("w-[48%] max-h-[70%]", LIGHT_THEME)).toStrictEqual({
      width: "48%",
      maxHeight: "70%"
    })
    expect(tw("mt-[0.5px]", LIGHT_THEME)).toStrictEqual({ marginTop: 0.5 })
    expect(tw("-mt-[2px]", LIGHT_THEME)).toStrictEqual({ marginTop: -2 })
    expect(tw("w-[3rem]", LIGHT_THEME)).toStrictEqual({})
  })

  it("expands inset-x-* and inset-y-* to both sides", () => {
    expect(tw("inset-x-0", LIGHT_THEME)).toStrictEqual({ left: 0, right: 0 })
    expect(tw("inset-y-2", LIGHT_THEME)).toStrictEqual({ top: 8, bottom: 8 })
  })

  it("resolves named container widths", () => {
    expect(tw("w-full max-w-sm", LIGHT_THEME)).toStrictEqual({
      width: "100%",
      maxWidth: 384
    })
    expect(tw("w-xs min-w-md", LIGHT_THEME)).toStrictEqual({
      width: 320,
      minWidth: 448
    })
  })

  it("resolves auto margins, monospace text, and transparent borders", () => {
    expect(tw("mx-auto my-auto", LIGHT_THEME)).toStrictEqual({
      marginLeft: "auto",
      marginRight: "auto",
      marginTop: "auto",
      marginBottom: "auto"
    })
    expect(tw("font-mono", LIGHT_THEME)).toStrictEqual({
      fontFamily: "monospace"
    })
    expect(tw("border border-transparent", LIGHT_THEME)).toStrictEqual({
      borderWidth: 1,
      borderColor: "transparent"
    })
  })

  it("expands size-* to both dimensions", () => {
    expect(tw("size-5", LIGHT_THEME)).toStrictEqual({ width: 20, height: 20 })
  })

  it("resolves colors against the active theme", () => {
    expect(tw("bg-surface", LIGHT_THEME)).toStrictEqual({
      backgroundColor: LIGHT_THEME.surface
    })
    expect(tw("bg-surface", DARK_THEME)).toStrictEqual({
      backgroundColor: DARK_THEME.surface
    })
    // Same class, different theme -> different value (cache stays scheme-aware).
    expect(tw("bg-surface", LIGHT_THEME)).not.toStrictEqual(
      tw("bg-surface", DARK_THEME)
    )
  })

  it("applies an opacity suffix to theme colors", () => {
    expect(tw("bg-danger/10", LIGHT_THEME)).toStrictEqual({
      backgroundColor: "#dc26261a"
    })
    expect(tw("text-success", LIGHT_THEME)).toStrictEqual({
      color: LIGHT_THEME.success
    })
    expect(
      tw("bg-accent/15", { ...LIGHT_THEME, accent: "rgb(0, 0, 255)" })
    ).toStrictEqual({ backgroundColor: "rgb(0, 0, 255)" })
  })

  it("does not reuse a cached style after one token changes", () => {
    expect(tw("bg-accent", LIGHT_THEME)).toStrictEqual({
      backgroundColor: LIGHT_THEME.accent
    })
    expect(
      tw("bg-accent", { ...LIGHT_THEME, accent: "#000000" })
    ).toStrictEqual({ backgroundColor: "#000000" })
  })

  it("distinguishes border width from border color", () => {
    expect(tw("border-2", LIGHT_THEME)).toStrictEqual({ borderWidth: 2 })
    expect(tw("border-border", LIGHT_THEME)).toStrictEqual({
      borderColor: LIGHT_THEME.border
    })
  })

  it("distinguishes text size from text color", () => {
    expect(tw("text-sm", LIGHT_THEME)).toMatchObject({ fontSize: 14 })
    expect(tw("text-foreground", LIGHT_THEME)).toStrictEqual({
      color: LIGHT_THEME.foreground
    })
  })

  it("resolves radius and opacity", () => {
    expect(tw("rounded", LIGHT_THEME)).toStrictEqual({ borderRadius: 4 })
    expect(tw("rounded-full", LIGHT_THEME)).toStrictEqual({
      borderRadius: 9999
    })
    expect(tw("opacity-50", LIGHT_THEME)).toStrictEqual({ opacity: 0.5 })
  })

  it("resolves black and white scrims with opacity", () => {
    expect(tw("bg-black/30", LIGHT_THEME)).toStrictEqual({
      backgroundColor: "rgba(0, 0, 0, 0.3)"
    })
    expect(tw("bg-black/50", DARK_THEME)).toStrictEqual({
      backgroundColor: "rgba(0, 0, 0, 0.5)"
    })
    expect(tw("bg-white", LIGHT_THEME)).toStrictEqual({
      backgroundColor: "rgba(255, 255, 255, 1)"
    })
  })

  it("resolves shadows to iOS shadow props and Android elevation", () => {
    expect(tw("shadow-lg", LIGHT_THEME)).toMatchObject({
      shadowColor: "#000",
      shadowRadius: 15,
      elevation: 8
    })
    expect(tw("shadow-none", LIGHT_THEME)).toStrictEqual({
      shadowOpacity: 0,
      elevation: 0
    })
    expect(tw("shadow-unknown", LIGHT_THEME)).toStrictEqual({})
  })

  it("ignores unknown tokens instead of throwing", () => {
    expect(tw("not-a-real-class flex-row", LIGHT_THEME)).toStrictEqual({
      flexDirection: "row"
    })
  })

  it("lets later classes win, so callers can override", () => {
    expect(tw("p-2 p-4", LIGHT_THEME)).toStrictEqual({ padding: 16 })
  })

  it("tolerates extra whitespace from conditional class strings", () => {
    expect(tw("  flex-row   items-center  ", LIGHT_THEME)).toStrictEqual({
      flexDirection: "row",
      alignItems: "center"
    })
  })

  it("returns a stable reference for repeat calls (cache)", () => {
    const a = tw("flex-1 gap-2", LIGHT_THEME)
    const b = tw("flex-1 gap-2", LIGHT_THEME)
    expect(a).toBe(b)
  })
})
