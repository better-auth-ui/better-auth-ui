import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, relative, resolve } from "node:path"
import { API } from "tsrs/async"
import {
  collectProgramDiagnostics,
  formatDiagnostics
} from "../../../tools/vite/typescript-api"
import {
  createReactRegistry,
  readRegistryMetadata,
  type RegistryBase
} from "../scripts/registry-graph"

const exampleRoot = resolve(import.meta.dirname, "..")
const baseExampleRoot = resolve(exampleRoot, "../start-shadcn-baseui-example")
export const ariaExampleRoot = resolve(
  exampleRoot,
  "../start-shadcn-aria-example"
)
const repoRoot = resolve(exampleRoot, "../..")
const metadata = readRegistryMetadata(
  resolve(exampleRoot, "registry.metadata.json")
)

const createRegistry = (base: RegistryBase) =>
  createReactRegistry({
    base,
    baseExampleRoot,
    ariaExampleRoot,
    metadata,
    metadataRoot: exampleRoot,
    radixExampleRoot: exampleRoot,
    repoRoot
  })

export const radixRegistry = createRegistry("radix")
export const baseRegistry = createRegistry("base")
export const ariaRegistry = createRegistry("aria")

export const item = (
  registry: ReturnType<typeof createRegistry>,
  name: string
) => {
  const registryItem = registry.items.find((entry) => entry.name === name)

  if (!registryItem) {
    throw new Error(`Missing registry item ${name}`)
  }

  return registryItem
}

export const bases = [
  ["radix", radixRegistry, exampleRoot],
  ["base", baseRegistry, baseExampleRoot],
  ["aria", ariaRegistry, ariaExampleRoot]
] as const

export async function typecheckInstallation(
  registry: ReturnType<typeof createRegistry>,
  sourceRoot: string,
  entries: readonly string[],
  files?: ReadonlyMap<string, string>
) {
  const fixtureRoot = resolve(sourceRoot, "node_modules")
  mkdirSync(fixtureRoot, { recursive: true })
  const installation = mkdtempSync(resolve(fixtureRoot, ".auth-install-"))
  try {
    const roots = new Set<string>()
    const visited = new Set<string>()
    const install = (name: string) => {
      if (visited.has(name)) return
      visited.add(name)
      const entry = item(registry, name)
      for (const file of entry.files ?? []) {
        if (!file.target) throw new Error(`Missing target for ${file.path}`)
        const destination = resolve(installation, "src", file.target.slice(1))
        mkdirSync(dirname(destination), { recursive: true })
        cpSync(resolve(repoRoot, file.path), destination)
        roots.add(destination)
      }
      for (const dependency of entry.registryDependencies ?? []) {
        if (dependency.startsWith("https://better-auth-ui.com/r/")) {
          install(basename(new URL(dependency).pathname, ".json"))
        }
      }
    }
    for (const name of entries) install(name)
    if (files) {
      for (const [file, contents] of files) {
        const path = resolve(installation, "src", file)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, contents)
        roots.add(path)
      }
      if (files.has("router.tsx")) {
        writeFileSync(resolve(installation, "src/styles.css"), "")
        execFileSync("tsr", ["generate"], { cwd: installation })
      } else {
        writeFileSync(resolve(installation, "src/app/globals.css"), "")
      }
    }
    // Host-provided shadcn primitives, without optional auth plugins.
    for (const path of ["components/ui"]) {
      cpSync(
        resolve(sourceRoot, "src", path),
        resolve(installation, "src", path),
        {
          recursive: true
        }
      )
    }
    const config = resolve(installation, "tsconfig.json")
    writeFileSync(
      config,
      `${JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "bundler",
            jsx: "react-jsx",
            strict: true,
            skipLibCheck: true,
            noEmit: true,
            esModuleInterop: true,
            paths: { "@/*": ["./src/*"] },
            types: ["react", "react-dom", "vite/client"]
          },
          files: [...roots].map((root) => relative(installation, root))
        },
        null,
        2
      )}\n`
    )
    const api = new API({ cwd: installation })
    try {
      const snapshot = await api.createSnapshot({
        openProjects: [config]
      })
      try {
        const project = snapshot.getConfiguredProject(config)
        if (!project)
          throw new Error(`Cannot open ${entries.join(", ")} installation`)
        const diagnostics = await collectProgramDiagnostics(project.program)
        return await formatDiagnostics(diagnostics, installation)
      } finally {
        await snapshot.dispose()
      }
    } finally {
      await api.close()
    }
  } finally {
    rmSync(installation, { recursive: true, force: true })
  }
}
