// Counts UI lint violations inside CSS `@apply` rules, which the shadcn lint
// rules cannot see. Arbitrary values are any class with `[...]`. Raw colors are
// Tailwind palette colors (`text-gray-500`) and arbitrary color literals
// (`bg-[#fff]`). Use theme tokens or `@utility` classes instead.

const palette =
  "slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose"
const colorPrefix =
  "(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|accent|caret|decoration|placeholder|shadow|divide(?:-[xy])?)"
const rawColor = new RegExp(
  `^${colorPrefix}-(?:(?:${palette})-\\d{2,3}(?:/|$)|\\[(?:#|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\\())`,
  "u"
)

/** Drops variants such as `hover:` or `[&>svg]:` and the `!` and `-` markers. */
function utilityOf(token: string): string {
  let depth = 0
  let start = 0
  for (let index = 0; index < token.length; index++) {
    const char = token[index]
    if (char === "[" || char === "(") depth++
    else if (char === "]" || char === ")") depth--
    else if (char === ":" && depth === 0) start = index + 1
  }
  return token
    .slice(start)
    .replace(/^!/u, "")
    .replace(/!$/u, "")
    .replace(/^-/u, "")
}

export type ApplyViolations = {
  /** Classes with an arbitrary value or variant, such as `p-[3px]`. */
  readonly applyArbitraryValues: number
  /** Raw palette or literal colors, such as `text-gray-500` or `bg-[#fff]`. */
  readonly applyRawColors: number
}

export function countApplyViolations(
  stylesheets: readonly string[]
): ApplyViolations {
  let applyArbitraryValues = 0
  let applyRawColors = 0
  for (const css of stylesheets) {
    const code = css.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
    for (const match of code.matchAll(/@apply\s+([^;{}]+)/gu)) {
      for (const token of (match[1] ?? "").trim().split(/\s+/u)) {
        if (token.includes("[")) applyArbitraryValues++
        if (rawColor.test(utilityOf(token))) applyRawColors++
      }
    }
  }
  return { applyArbitraryValues, applyRawColors }
}
