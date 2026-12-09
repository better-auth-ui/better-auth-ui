/**
 * Checks that every file in each example's `src/components/ui` is
 * byte-identical to what the shadcn CLI writes for `shadcn add <name>` with
 * that example's `components.json`.
 *
 * The CLI only reports whether a file would change after it trims both
 * sides, so this script reads the exact upstream content with
 * `shadcn add <name> --dry-run --view <path>` and compares bytes. Any
 * difference counts as drift, including whitespace and line endings.
 *
 * Each component is resolved in its own CLI run. In shadcn 4.19, removing
 * `"use client"` for `rsc: false` projects uses a global regex, so a batch
 * `shadcn add a b c` keeps the directive in every second file. Single runs
 * give stable output.
 *
 * Usage:
 *   bun tools/shadcn/check-ui-upstream.ts [--fix] [example-dir...]
 *
 * `--fix` writes the upstream content over each drifted file. It does not
 * install dependencies or change any other file.
 *
 * The check fetches registry items, so it needs network access.
 */
import { execFile } from "node:child_process"
import { readdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve as resolvePath } from "node:path"

type Example = {
  /** Example directory, relative to the repository root. */
  dir: string
  /** Registry namespace for item names, such as `@zaidan`. */
  registry?: string
  /** Local ui files that the registry does not provide. */
  local?: string[]
}

const EXAMPLES: Example[] = [
  { dir: "examples/start-shadcn-example" },
  { dir: "examples/start-shadcn-baseui-example" },
  { dir: "examples/start-shadcn-aria-example" },
  { dir: "examples/next-shadcn-example" },
  {
    dir: "examples/start-solid-zaidan-example",
    registry: "@zaidan",
    // Zaidan has no sonner item, so the example keeps its own toaster.
    local: ["sonner.tsx"]
  }
]

const UI_DIR = "src/components/ui"
const CONCURRENCY = 4

const root = resolvePath(import.meta.dir, "../..")
const shadcn = join(root, "node_modules/.bin/shadcn")

/** Runs the shadcn CLI and resolves with its stdout. */
function runShadcn(args: string[], cwd: string) {
  return new Promise<string>((resolve, reject) => {
    execFile(
      process.execPath,
      [shadcn, ...args],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
        maxBuffer: 16 * 1024 * 1024
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${stdout}${stderr}`.trim() || error.message))
        } else {
          resolve(stdout)
        }
      }
    )
  })
}

type Result =
  | { status: "identical"; path: string }
  | { status: "drift"; path: string; line: number }
  | { status: "error"; path: string; message: string }

// oxlint-disable-next-line eslint/prefer-regex-literals -- a literal containing ESC would trip no-control-regex
const ANSI_PATTERN = new RegExp(String.raw`\u001B\[[0-9;]*m`, "gu")

/** Rebuilds the file content that `--dry-run --view` prints in a box. */
function parseView(output: string, path: string): string {
  const lines = output.replaceAll(ANSI_PATTERN, "").split("\n")
  const header = lines.findIndex((line) => line.startsWith(`├ ${path} (`))
  const match = lines[header]?.match(/ (\d+) lines$/u)
  if (!match?.[1]) {
    throw new Error(`no file view for ${path} in CLI output:\n${output}`)
  }

  const content: string[] = []
  for (const line of lines.slice(header + 2)) {
    if (line.startsWith("│ └")) break
    if (line === "│ │") {
      content.push("")
    } else if (line.startsWith("│ │ ")) {
      content.push(line.slice(4))
    } else {
      throw new Error(`unexpected line in view of ${path}: ${line}`)
    }
  }

  const expected = Number(match[1])
  if (content.length !== expected) {
    throw new Error(
      `view of ${path} has ${content.length} lines, expected ${expected}`
    )
  }
  return content.join("\n")
}

/** Returns the first 1-based line where the two texts differ. */
function firstDifferentLine(local: string, upstream: string) {
  const a = local.split("\n")
  const b = upstream.split("\n")
  const index = a.findIndex((line, i) => line !== b[i])
  return (index === -1 ? a.length : index) + 1
}

async function checkFile(
  example: Example,
  file: string,
  fix: boolean
): Promise<Result> {
  const cwd = join(root, example.dir)
  const path = `${UI_DIR}/${file}`
  const name = file.replace(/\.tsx?$/u, "")
  const item = example.registry ? `${example.registry}/${name}` : name

  let upstream: string
  try {
    const stdout = await runShadcn(
      ["add", item, "--dry-run", "--view", path],
      cwd
    )
    upstream = parseView(stdout, path)
  } catch (error) {
    return {
      status: "error",
      path,
      message: error instanceof Error ? error.message : String(error)
    }
  }

  const local = await readFile(join(cwd, path), "utf8")
  if (local === upstream) return { status: "identical", path }

  if (fix) await writeFile(join(cwd, path), upstream)
  return { status: "drift", path, line: firstDifferentLine(local, upstream) }
}

/** Runs tasks with a fixed number of CLI processes at a time. */
async function runPool<T>(tasks: (() => Promise<T>)[], size: number) {
  const results: T[] = []
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const index = next
      next += 1
      const task = tasks[index]
      if (task) results[index] = await task()
    }
  }
  await Promise.all(Array.from({ length: size }, worker))
  return results
}

const args = process.argv.slice(2)
const fix = args.includes("--fix")
const filters = args
  .filter((arg) => arg !== "--fix")
  .map((arg) => arg.replace(/\/+$/u, ""))
const matches = (filter: string, example: Example) =>
  example.dir === filter || example.dir.endsWith(`/${filter}`)
const unmatched = filters.filter(
  (filter) => !filter || !EXAMPLES.some((example) => matches(filter, example))
)
if (unmatched.length > 0) {
  console.error(
    `No example matches: ${unmatched.map((filter) => JSON.stringify(filter)).join(", ")}`
  )
  process.exit(2)
}
const examples = EXAMPLES.filter(
  (example) =>
    filters.length === 0 || filters.some((filter) => matches(filter, example))
)

let drift = false
let errors = false
for (const example of examples) {
  const files = (await readdir(join(root, example.dir, UI_DIR)))
    .filter((file) => /\.tsx?$/u.test(file))
    .filter((file) => !example.local?.includes(file))
    .sort()
  const results = await runPool(
    files.map((file) => () => checkFile(example, file, fix)),
    CONCURRENCY
  )

  const drifted = results.filter((result) => result.status !== "identical")
  console.log(
    `${example.dir}: ${files.length - drifted.length}/${files.length} identical`
  )
  for (const result of drifted) {
    if (result.status === "drift") {
      drift = true
      const action = fix ? "updated" : "differs"
      console.log(`  ${action}: ${result.path} (from line ${result.line})`)
    } else {
      errors = true
      console.log(`  error: ${result.path}\n    ${result.message}`)
    }
  }
}

if (drift && !fix) {
  console.log(
    "\nRun with --fix to write the upstream files, then review the diff."
  )
}
process.exit(errors || (drift && !fix) ? 1 : 0)
