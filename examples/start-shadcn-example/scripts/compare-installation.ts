import { execFileSync, spawnSync } from "node:child_process"
import { readFileSync, lstatSync } from "node:fs"
import { posix, resolve } from "node:path"
import { parseSync } from "oxc-parser"
import { registryItemSchema } from "shadcn/schema"
import { moduleSpecifiers } from "./registry-graph"

const authPath = /^src\/(?:components|lib)\/auth\//u
const testPath =
  /(?:^|\/)(?:__tests__|tests|fixtures)\/|\.(?:spec|test|stories)\./u
const registryName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const sorted = (files: Iterable<string>) => [...files].sort()

/** Keep declarations and other implicit entry points alongside ordinary imports. */
export function inspectInstallation(
  files: ReadonlyMap<string, string>,
  entryPoints: readonly string[],
  preserve: readonly string[] = []
) {
  const edges = new Map<string, string[]>()
  const runtime = new Set<string>()
  const tests = new Set<string>()
  const reserved = new Set(preserve)
  for (const entry of reserved)
    if (!files.has(entry)) throw new Error(`Missing preserved copy ${entry}`)
  const dynamic = new Set<string>()
  for (const entry of entryPoints) {
    if (!files.has(entry)) throw new Error(`Missing entry point ${entry}`)
    if (!testPath.test(entry)) runtime.add(entry)
  }
  for (const [file, source] of files) {
    if (testPath.test(file)) tests.add(file)
    else if (!authPath.test(file)) runtime.add(file)

    const result = parseSync(file, source)
    if (result.errors.length > 0) throw new Error(`Cannot parse ${file}`)
    const imports = moduleSpecifiers(result.program, () => {
      dynamic.add(file)
    })
    const targets = []
    for (const name of imports) {
      const specifier = name.split("?")[0] ?? ""
      const path = specifier.startsWith("@/")
        ? posix.join("src", specifier.slice(2))
        : specifier.startsWith(".")
          ? posix.join(posix.dirname(file), specifier)
          : undefined
      if (!path) continue
      const stem = path.replace(/\.jsx?$/u, "")
      const target = [
        path,
        ...[".ts", ".tsx", ".js", ".jsx"].flatMap((ext) => [
          stem + ext,
          `${stem}/index${ext}`
        ])
      ].find((key) => files.has(key))
      if (target) targets.push(target)
      else if (authPath.test(path))
        throw new Error(`Missing ${name} in ${file}`)
    }
    edges.set(file, targets)
  }

  for (const roots of [runtime, tests, reserved]) {
    for (const file of roots) {
      for (const target of edges.get(file) ?? []) roots.add(target)
    }
  }
  const modules = sorted(files.keys()).filter(
    (path) => authPath.test(path) && !testPath.test(path)
  )
  return {
    runtime: modules.filter((path) => runtime.has(path)),
    tests: modules.filter((path) => !runtime.has(path) && tests.has(path)),
    preserved: modules.filter(
      (path) => !runtime.has(path) && !tests.has(path) && reserved.has(path)
    ),
    unreferenced: modules.filter(
      (path) => !runtime.has(path) && !tests.has(path) && !reserved.has(path)
    ),
    dynamic: sorted(dynamic)
  }
}

/** Resolve only local Better Auth UI registry items. Never fetch dependencies. */
export function registryProjection(
  items: readonly string[],
  read: (name: string) => unknown
) {
  const files = new Map<string, string>()
  const pending = new Set(items)
  for (const name of pending) {
    if (!registryName.test(name))
      throw new Error(`Invalid registry item ${name}`)
    const item = registryItemSchema.parse(read(name))
    if (item.name !== name) throw new Error(`Expected registry item ${name}`)
    for (const dependency of item.registryDependencies ?? []) {
      if (dependency.startsWith("https://better-auth-ui.com/r/")) {
        pending.add(posix.basename(new URL(dependency).pathname, ".json"))
      }
    }
    for (const { target, content } of item.files ?? []) {
      if (!target?.startsWith("@")) continue
      const file = posix.join("src", target.slice(1))
      if (!authPath.test(file)) continue
      if (content === undefined)
        throw new Error(`Missing registry content for ${file}`)
      if (files.has(file) && files.get(file) !== content)
        throw new Error(`Conflicting definitions of ${file}`)
      files.set(file, content)
    }
  }
  return files
}

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, "utf8")) as unknown
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

if (import.meta.main) {
  const [root, option] = process.argv.slice(2)
  if (!root || (option && option !== "--diff" && option !== "--check"))
    throw new Error(
      "Pass an application root and optionally --diff or --check."
    )
  const selection = readJson(resolve(root, "auth-registry.json"))
  if (
    !selection ||
    typeof selection !== "object" ||
    !("style" in selection) ||
    typeof selection.style !== "string" ||
    !registryName.test(selection.style) ||
    !("items" in selection) ||
    !strings(selection.items) ||
    selection.items.length === 0 ||
    !("entryPoints" in selection) ||
    !strings(selection.entryPoints) ||
    !("local" in selection) ||
    !strings(selection.local)
  )
    throw new Error("Invalid auth-registry.json")
  const config = readJson(resolve(root, "components.json"))
  if (
    !config ||
    typeof config !== "object" ||
    !("style" in config) ||
    config.style !== selection.style
  )
    throw new Error("Registry style does not match components.json")
  const registry = resolve(
    process.env["BAUI_REGISTRY_ROOT"] ??
      resolve(import.meta.dirname, "../../../apps/docs/public/r"),
    selection.style
  )
  const generated = registryProjection(selection.items, (name) =>
    readJson(resolve(registry, `${name}.json`))
  )
  const files = new Map<string, string>()
  const names = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8" }
  )
  for (const name of names.split("\0")) {
    if (
      /\.[cm]?[jt]sx?$/u.test(name) &&
      (!name.endsWith(".d.ts") || selection.entryPoints.includes(name)) &&
      lstatSync(resolve(root, name), { throwIfNoEntry: false })?.isFile()
    )
      files.set(name, readFileSync(resolve(root, name), "utf8"))
  }
  const preserve = "preserve" in selection ? selection.preserve : []
  if (!strings(preserve))
    throw new Error("Expected preserve to list file paths")
  const report = inspectInstallation(files, selection.entryPoints, preserve)
  const local = new Set(selection.local)
  const kept = new Set([...report.runtime, ...report.tests])
  for (const name of local)
    if (!files.has(name)) throw new Error(`Missing local file ${name}`)
  const changed = sorted(generated.keys()).filter(
    (name) =>
      kept.has(name) &&
      !local.has(name) &&
      files.get(name) !== generated.get(name)
  )
  console.log(
    JSON.stringify(
      {
        ...report,
        local: sorted(local),
        outsideSelection: sorted(kept).filter(
          (name) => !local.has(name) && !generated.has(name)
        ),
        additions: sorted(generated.keys()).filter((name) => !files.has(name)),
        changed
      },
      null,
      2
    )
  )
  if (
    option === "--check" &&
    (report.unreferenced.length > 0 || report.dynamic.length > 0)
  )
    process.exitCode = 1
  if (option === "--diff") {
    for (const file of changed) {
      const diff = spawnSync(
        "git",
        ["diff", "--no-index", "--no-ext-diff", "--", file, "-"],
        {
          cwd: root,
          input: generated.get(file),
          stdio: ["pipe", "inherit", "inherit"]
        }
      )
      if (diff.status !== 1) throw new Error(`Could not compare ${file}`)
    }
  }
}
