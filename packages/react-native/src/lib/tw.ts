import type { TextStyle, ViewStyle } from "react-native"
import type { ThemeColors } from "./theme-colors"

/**
 * A small, self-contained `className -> React Native style` resolver scoped to
 * the utility vocabulary this library uses. It lets the components author with
 * compact class strings while shipping plain RN styles — so the consuming app
 * needs NO nativewind / uniwind / babel transform / metro config. Colors resolve
 * against the active {@link ThemeColors}. Unknown tokens are ignored (pass a
 * `style` prop for anything outside this vocabulary).
 */

type Style = ViewStyle & TextStyle

const COLOR: Record<string, keyof ThemeColors> = {
  accent: "accent",
  "accent-foreground": "accentForeground",
  surface: "surface",
  "surface-secondary": "surfaceSecondary",
  foreground: "foreground",
  muted: "muted",
  danger: "danger",
  "danger-foreground": "dangerForeground",
  success: "success",
  "success-foreground": "successForeground",
  warning: "warning",
  border: "border"
}

/**
 * Resolve a theme color class value such as `accent` or `danger/15`. The
 * opacity suffix applies to hex colors; other color strings are returned as is.
 */
function themeColor(value: string, colors: ThemeColors): string | undefined {
  const [, name = value, alpha] = /^(.+)\/(\d{1,3})$/u.exec(value) ?? []
  const key = COLOR[name]
  if (!key) return undefined
  const color = colors[key]
  if (alpha === undefined) return color
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/iu.exec(color)?.[1]
  if (!hex) return color
  const full = hex.length === 3 ? hex.replaceAll(/./gu, "$&$&") : hex
  const a = Math.round((Math.min(Number(alpha), 100) / 100) * 255)
  return `#${full}${a.toString(16).padStart(2, "0")}`
}

const FONT_SIZE: Record<string, [number, number]> = {
  xs: [12, 16],
  sm: [14, 20],
  base: [16, 24],
  lg: [18, 28],
  xl: [20, 28],
  "2xl": [24, 32],
  "3xl": [30, 36]
}
const FONT_WEIGHT: Record<string, TextStyle["fontWeight"]> = {
  thin: "100",
  light: "300",
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  extrabold: "800"
}
const LEADING: Record<string, number> = {
  none: 16,
  tight: 18,
  snug: 20,
  normal: 24,
  relaxed: 28,
  loose: 32
}
const TRACKING: Record<string, number> = {
  tighter: -0.8,
  tight: -0.4,
  normal: 0,
  wide: 0.4,
  wider: 0.8,
  widest: 1.6
}
// Fixed black and white for scrims and overlays, which stay the same in both
// color schemes. `bg-black/30` resolves to 30% opacity.
const FIXED_COLOR: Record<string, string> = {
  black: "0, 0, 0",
  white: "255, 255, 255"
}

// Tailwind's shadow scale, as iOS shadow props plus an Android elevation.
const SHADOW: Record<string, Style> = {
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1
  },
  md: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4
  },
  lg: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 8
  },
  none: { shadowOpacity: 0, elevation: 0 }
}

// Tailwind's named container widths, used by max-w-* and w-*.
const CONTAINER: Record<string, number> = {
  "3xs": 256,
  "2xs": 288,
  xs: 320,
  sm: 384,
  md: 448,
  lg: 512,
  xl: 576,
  "2xl": 672,
  "3xl": 768
}

const RADIUS: Record<string, number> = {
  none: 0,
  sm: 4,
  DEFAULT: 4,
  md: 6,
  lg: 8,
  xl: 12,
  "2xl": 16,
  "3xl": 24,
  full: 9999
}

/**
 * tailwind spacing scale: `n` -> n * 4 px (supports `full`, `px`, fractions,
 * and arbitrary `[12px]` / `[48%]` lengths).
 */
function space(n: string): number | `${number}%` | undefined {
  if (n === "full") return "100%"
  if (n === "px") return 1
  if (n === "auto") return undefined
  if (n.endsWith("/2")) return "50%"
  if (n.endsWith("/3")) return "33.333333%"
  const [, amount, unit] = /^\[(\d*\.?\d+)(px|%)\]$/u.exec(n) ?? []
  if (amount && unit)
    return unit === "%" ? `${Number(amount)}%` : Number(amount)
  const v = Number(n)
  return Number.isNaN(v) ? undefined : v * 4
}

const FIXED: Record<string, Style> = {
  flex: { display: "flex" },
  "flex-row": { flexDirection: "row" },
  "flex-col": { flexDirection: "column" },
  "flex-wrap": { flexWrap: "wrap" },
  "flex-1": { flex: 1 },
  "flex-none": { flexGrow: 0, flexShrink: 0 },
  "items-center": { alignItems: "center" },
  "items-start": { alignItems: "flex-start" },
  "items-end": { alignItems: "flex-end" },
  "items-stretch": { alignItems: "stretch" },
  "items-baseline": { alignItems: "baseline" },
  "justify-center": { justifyContent: "center" },
  "justify-between": { justifyContent: "space-between" },
  "justify-around": { justifyContent: "space-around" },
  "justify-start": { justifyContent: "flex-start" },
  "justify-end": { justifyContent: "flex-end" },
  "self-start": { alignSelf: "flex-start" },
  "self-center": { alignSelf: "center" },
  "self-end": { alignSelf: "flex-end" },
  "self-stretch": { alignSelf: "stretch" },
  "shrink-0": { flexShrink: 0 },
  shrink: { flexShrink: 1 },
  "grow-0": { flexGrow: 0 },
  grow: { flexGrow: 1 },
  "w-full": { width: "100%" },
  "w-fit": { alignSelf: "flex-start" },
  "w-auto": {},
  "h-full": { height: "100%" },
  "h-auto": {},
  absolute: { position: "absolute" },
  relative: { position: "relative" },
  "overflow-hidden": { overflow: "hidden" },
  "overflow-visible": { overflow: "visible" },
  border: { borderWidth: 1 },
  "border-0": { borderWidth: 0 },
  "border-t": { borderTopWidth: 1 },
  "border-b": { borderBottomWidth: 1 },
  "border-l": { borderLeftWidth: 1 },
  "border-r": { borderRightWidth: 1 },
  "border-dashed": { borderStyle: "dashed" },
  "border-solid": { borderStyle: "solid" },
  "bg-transparent": { backgroundColor: "transparent" },
  "text-center": { textAlign: "center" },
  "text-left": { textAlign: "left" },
  "text-right": { textAlign: "right" },
  uppercase: { textTransform: "uppercase" },
  lowercase: { textTransform: "lowercase" },
  capitalize: { textTransform: "capitalize" },
  italic: { fontStyle: "italic" },
  // Txt maps this generic family to a platform font. It also reads `truncate`
  // to set numberOfLines, which is a Text prop rather than a style.
  "font-mono": { fontFamily: "monospace" },
  "border-transparent": { borderColor: "transparent" },
  "ml-auto": { marginLeft: "auto" },
  "mr-auto": { marginRight: "auto" },
  "mx-auto": { marginLeft: "auto", marginRight: "auto" },
  "mt-auto": { marginTop: "auto" },
  "mb-auto": { marginBottom: "auto" },
  "my-auto": { marginTop: "auto", marginBottom: "auto" },
  truncate: {}
}

const SPACE_PROP: Record<string, keyof ViewStyle> = {
  gap: "gap",
  "gap-x": "columnGap",
  "gap-y": "rowGap",
  p: "padding",
  px: "paddingHorizontal",
  py: "paddingVertical",
  pt: "paddingTop",
  pb: "paddingBottom",
  pl: "paddingLeft",
  pr: "paddingRight",
  m: "margin",
  mx: "marginHorizontal",
  my: "marginVertical",
  mt: "marginTop",
  mb: "marginBottom",
  ml: "marginLeft",
  mr: "marginRight",
  w: "width",
  h: "height",
  "min-w": "minWidth",
  "min-h": "minHeight",
  "max-w": "maxWidth",
  "max-h": "maxHeight",
  top: "top",
  bottom: "bottom",
  left: "left",
  right: "right",
  inset: "inset"
}

const SPACE_RE = new RegExp(
  `^(${Object.keys(SPACE_PROP)
    .sort((a, b) => b.length - a.length)
    .join("|")})-(.+)$`,
  "u"
)

function token(raw: string, colors: ThemeColors): Style | null {
  // negative utilities: `-mx-4`
  const neg = raw.startsWith("-")
  const tok = neg ? raw.slice(1) : raw

  const fixed = FIXED[tok]
  if (fixed) return fixed

  const [, insetAxis, insetValue] = /^inset-([xy])-(.+)$/u.exec(tok) ?? []
  if (insetAxis && insetValue) {
    const val = space(insetValue)
    if (val === undefined) return null
    const n = typeof val === "number" && neg ? -val : val
    return insetAxis === "x" ? { left: n, right: n } : { top: n, bottom: n }
  }
  const [, containerKey, containerValue] =
    /^(max-w|min-w|w)-(.+)$/u.exec(tok) ?? []
  const container = containerValue ? CONTAINER[containerValue] : undefined
  if (containerKey && container !== undefined) {
    const prop = containerKey === "w" ? "width" : SPACE_PROP[containerKey]
    return prop ? { [prop]: container } : null
  }

  const [, spaceKey, spaceValue] = tok.match(SPACE_RE) ?? []
  if (spaceKey && spaceValue) {
    const prop = SPACE_PROP[spaceKey]
    const val = space(spaceValue)
    if (!prop || val === undefined) return null
    const n = typeof val === "number" && neg ? -val : val
    return { [prop]: n }
  }
  const [, sizeValue] = /^size-(.+)$/u.exec(tok) ?? []
  if (sizeValue) {
    const val = space(sizeValue)
    return val === undefined ? null : { width: val, height: val }
  }
  const rounded = /^rounded(?:-(.+))?$/u.exec(tok)
  if (rounded) return { borderRadius: RADIUS[rounded[1] ?? "DEFAULT"] ?? 4 }

  const [, opacity] = /^opacity-(\d+)$/u.exec(tok) ?? []
  if (opacity) return { opacity: Number(opacity) / 100 }

  const [, text] = /^text-(.+)$/u.exec(tok) ?? []
  if (text) {
    const fs = FONT_SIZE[text]
    if (fs) return { fontSize: fs[0], lineHeight: fs[1] }
    const color = themeColor(text, colors)
    return color ? { color } : null
  }
  const [, font] = /^font-(.+)$/u.exec(tok) ?? []
  if (font) {
    const fontWeight = FONT_WEIGHT[font]
    return fontWeight ? { fontWeight } : null
  }

  const [, leading] = /^leading-(.+)$/u.exec(tok) ?? []
  if (leading) {
    const lineHeight = LEADING[leading]
    return lineHeight ? { lineHeight } : null
  }

  const [, tracking] = /^tracking-(.+)$/u.exec(tok) ?? []
  if (tracking) {
    const letterSpacing = TRACKING[tracking]
    return letterSpacing === undefined ? null : { letterSpacing }
  }

  const [, fixedColor, alpha] =
    /^bg-(black|white)(?:\/(\d{1,3}))?$/u.exec(tok) ?? []
  if (fixedColor) {
    const rgb = FIXED_COLOR[fixedColor]
    const a = alpha === undefined ? 1 : Math.min(Number(alpha), 100) / 100
    return { backgroundColor: `rgba(${rgb}, ${a})` }
  }

  const [, shadow] = /^shadow(?:-(.+))?$/u.exec(tok) ?? []
  if (tok === "shadow" || shadow) return SHADOW[shadow ?? "sm"] ?? null

  const [, bg] = /^bg-(.+)$/u.exec(tok) ?? []
  if (bg) {
    const backgroundColor = themeColor(bg, colors)
    return backgroundColor ? { backgroundColor } : null
  }

  const [, borderWidth] = /^border-(\d+)$/u.exec(tok) ?? []
  if (borderWidth) return { borderWidth: Number(borderWidth) }

  const [, borderColor] = /^border-(.+)$/u.exec(tok) ?? []
  if (borderColor) {
    const color = themeColor(borderColor, colors)
    return color ? { borderColor: color } : null
  }

  const [, zIndex] = /^z-(\d+)$/u.exec(tok) ?? []
  if (zIndex) return { zIndex: Number(zIndex) }

  return null
}

// Module-level cache: each unique (palette, className) is parsed once, then
// O(1). The key includes every color, so overriding one token is not stale.
const cache = new Map<string, Style>()

/** Resolve a class string to a React Native style object. */
export function tw(className: string | undefined, colors: ThemeColors): Style {
  if (!className) return {}
  const key = `${Object.values(colors).join(",")}|${className}`
  const hit = cache.get(key)
  if (hit) return hit
  const out: Style = {}
  for (const t of className.trim().split(/\s+/u)) {
    if (!t) continue
    const frag = token(t, colors)
    if (frag) Object.assign(out, frag)
  }
  cache.set(key, out)
  return out
}
