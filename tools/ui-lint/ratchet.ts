/**
 * UI lint ratchet. Fails when the exceptions to the UI lint policy in
 * AGENTS.md grow. When you remove an exception, lower the matching number in
 * BASELINE in the same change. Narrowing a category to specific classes moves
 * a count from categoryGrants to allowEntries; update both numbers then.
 */
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { countApplyViolations } from "./apply"

const BASELINE = {
  /** File globs in overrides that change a UI lint rule. */
  overrideFiles: 26,
  /** Category grants beyond layout (spacing, color, ...) in allow lists. */
  categoryGrants: 30,
  /** Specific classes and globs in allow lists, including contracts. */
  allowEntries: 28,
  /** Inline oxlint-disable comments that name a UI lint rule. */
  inlineDisables: 39,
  /** Classes with `[...]` inside CSS `@apply` in docs and examples. */
  applyArbitraryValues: 0,
  /** Raw palette or literal colors inside CSS `@apply` in docs and examples. */
  applyRawColors: 0
}

type Metric = keyof typeof BASELINE

const METRICS: Metric[] = [
  "overrideFiles",
  "categoryGrants",
  "allowEntries",
  "inlineDisables",
  "applyArbitraryValues",
  "applyRawColors"
]

const CATEGORIES = new Set([
  "color",
  "typography",
  "spacing",
  "shape",
  "effects",
  "motion"
])

const REQUIRED_DENY = ["[*:*", "*-[*:*", "*:[*]:*", "*:*!"]

const root = resolve(import.meta.dir, "../..")

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []

const isUiRule = (name: string): boolean =>
  name.startsWith("shadcn/") ||
  name === "better-tailwindcss/no-restricted-classes"

function uiRules(rules: unknown): [string, unknown][] {
  if (!isObject(rules)) return []
  return Object.entries(rules).filter(([name]) => isUiRule(name))
}

function optionsOf(entry: unknown): Json | undefined {
  if (!Array.isArray(entry)) return undefined
  const options: unknown = entry[1]
  return isObject(options) ? options : undefined
}

function allowEntriesOf(rules: unknown): string[] {
  const entries: string[] = []
  for (const [, entry] of uiRules(rules)) {
    const options = optionsOf(entry)
    entries.push(...strings(options?.["allow"]))
    const contracts: unknown = options?.["contracts"]
    if (!Array.isArray(contracts)) continue
    for (const contract of contracts) {
      if (isObject(contract)) entries.push(...strings(contract["allow"]))
    }
  }
  return entries
}

const config = Bun.JSONC.parse(
  await readFile(resolve(root, ".oxlintrc.json"), "utf8")
)
if (!isObject(config)) throw new Error(".oxlintrc.json is not an object")

const overrides = Array.isArray(config["overrides"]) ? config["overrides"] : []
const uiOverrides = overrides
  .filter((override) => isObject(override))
  .filter((override) => uiRules(override["rules"]).length > 0)

const sourceFiles = Bun.spawnSync(
  ["git", "ls-files", "--", "*.ts", "*.tsx", "*.js", "*.jsx"],
  { cwd: root }
)
  .stdout.toString()
  .split("\n")
  .filter(Boolean)

let inlineDisables = 0
for (const file of sourceFiles) {
  const text = await readFile(resolve(root, file), "utf8")
  for (const match of text.matchAll(
    /oxlint-disable(?:-next-line|-line)?\s+([^\n*]+)/gu
  )) {
    const named = (match[1] ?? "").split("--")[0] ?? ""
    if (named.split(/[\s,]+/u).some((name) => isUiRule(name))) {
      inlineDisables++
    }
  }
}

// The lint rules cannot see CSS @apply. The Zaidan base.css is registry
// output that consumers copy as is, so it is not counted.
const stylesheets = await Promise.all(
  Bun.spawnSync(
    ["git", "ls-files", "--", "apps/docs/*.css", "examples/*.css"],
    { cwd: root }
  )
    .stdout.toString()
    .split("\n")
    .filter(
      (file) =>
        file !== "" && !file.endsWith("zaidan-example/src/styles/base.css")
    )
    .map((file) => readFile(resolve(root, file), "utf8"))
)

const allowEntries = [config, ...uiOverrides].flatMap((scope) =>
  allowEntriesOf(scope["rules"])
)

const actual: Record<Metric, number> = {
  overrideFiles: uiOverrides.reduce(
    (sum, override) => sum + strings(override["files"]).length,
    0
  ),
  categoryGrants: allowEntries.filter((entry) => CATEGORIES.has(entry)).length,
  allowEntries: allowEntries.filter(
    (entry) => entry !== "layout" && !CATEGORIES.has(entry)
  ).length,
  inlineDisables,
  ...countApplyViolations(stylesheets)
}

const failures: string[] = []
const topRules = isObject(config["rules"]) ? config["rules"] : {}
const deny = strings(optionsOf(topRules["shadcn/no-restyle"])?.["deny"])
for (const pattern of REQUIRED_DENY) {
  if (!deny.includes(pattern)) {
    failures.push(`shadcn/no-restyle must deny "${pattern}".`)
  }
}

for (const key of METRICS) {
  if (actual[key] > BASELINE[key]) {
    failures.push(
      `${key} grew from ${BASELINE[key]} to ${actual[key]}. Fix the code instead of adding a UI lint exception.`
    )
  } else if (actual[key] < BASELINE[key]) {
    console.log(
      `${key} dropped from ${BASELINE[key]} to ${actual[key]}. Lower BASELINE.${key} in tools/ui-lint/ratchet.ts.`
    )
  }
}

if (failures.length > 0) {
  console.error(`UI lint ratchet failed:\n- ${failures.join("\n- ")}`)
  process.exit(1)
}
