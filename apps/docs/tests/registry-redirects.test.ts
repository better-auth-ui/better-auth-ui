import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

type Rule = { from: string; to: string; status: number }

const BASES = ["radix", "base", "aria"]
const STYLE_NAMES = [
  "vega",
  "nova",
  "maia",
  "lyra",
  "mira",
  "luma",
  "rhea",
  "sera"
]
const REGISTRY_STYLES = [
  ...BASES.flatMap((base) => STYLE_NAMES.map((name) => `${base}-${name}`)),
  "solid"
]

const rules: Rule[] = readFileSync(
  resolve(import.meta.dirname, "../public/_redirects"),
  "utf8"
)
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => {
    const [from = "", to = "", status = "302"] = line.split(/\s+/u)
    return { from, to, status: Number(status) }
  })

const isDynamic = (rule: Rule) => /[:*]/u.test(rule.from)

/**
 * Resolves a path the way Cloudflare's deployed asset worker does. Exact
 * rules win first. Rules with placeholders are sorted by UTF-8 bytes during
 * deployment, so file order does not decide which one matches first.
 */
const resolveRedirect = (pathname: string) => {
  const exact = rules.find((rule) => !isDynamic(rule) && rule.from === pathname)
  if (exact) return exact

  const dynamicRules = rules
    .filter((rule) => isDynamic(rule))
    .sort((left, right) =>
      Buffer.compare(Buffer.from(left.from), Buffer.from(right.from))
    )

  for (const rule of dynamicRules) {
    const pattern = rule.from
      .replaceAll(/[.+?^${}()|[\]\\]/gu, String.raw`\$&`)
      .replaceAll("*", "(?<splat>.*)")
      .replaceAll(/:([A-Za-z]\w*)/gu, "(?<$1>[^/]+)")
    const match = new RegExp(`^${pattern}$`, "u").exec(pathname)
    if (!match) continue

    let to = rule.to
    for (const [name, value] of Object.entries(match.groups ?? {})) {
      to = to.replaceAll(`:${name}`, value)
    }
    return { ...rule, to }
  }

  return undefined
}

describe("registry redirects", () => {
  it.each(REGISTRY_STYLES)(
    "serves the built %s registry files without a rewrite",
    (style) => {
      expect(resolveRedirect(`/r/${style}/organization.json`)).toBeUndefined()
      expect(resolveRedirect(`/r/${style}/registry.json`)).toBeUndefined()
    }
  )

  it.each(["default", "new-york"])(
    "serves the Radix registry for the legacy %s style",
    (style) => {
      expect(resolveRedirect(`/r/${style}/organization.json`)).toMatchObject({
        status: 200,
        to: "/r/radix-nova/organization.json"
      })
    }
  )

  it("redirects the old styles path to the style path", () => {
    expect(
      resolveRedirect("/r/styles/base-nova/organization.json")
    ).toStrictEqual({
      from: "/r/styles/:style/:name",
      status: 301,
      to: "/r/base-nova/organization.json"
    })
  })

  it("redirects items without a style to the Radix registry", () => {
    expect(resolveRedirect("/r/organization.json")).toMatchObject({
      status: 301,
      to: "/r/radix-nova/organization.json"
    })
  })
})
