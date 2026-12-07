import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, relative, resolve } from "node:path"
import { API } from "@typescript/native/unstable/async"
import { describe, expect, it } from "vitest"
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
const ariaExampleRoot = resolve(exampleRoot, "../start-shadcn-aria-example")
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

const radixRegistry = createRegistry("radix")
const baseRegistry = createRegistry("base")
const ariaRegistry = createRegistry("aria")

const item = (registry: ReturnType<typeof createRegistry>, name: string) => {
  const registryItem = registry.items.find((entry) => entry.name === name)

  if (!registryItem) {
    throw new Error(`Missing registry item ${name}`)
  }

  return registryItem
}

const targets = (name: string) =>
  item(radixRegistry, name).files?.map((file) => file.target) ?? []

describe("React registry import graph", () => {
  it.each([
    ["radix", radixRegistry, exampleRoot, "auth"],
    ["base", baseRegistry, baseExampleRoot, "auth"],
    ["aria", ariaRegistry, ariaExampleRoot, "auth"],
    ["aria with all plugins", ariaRegistry, ariaExampleRoot, "all"]
  ] as const)(
    "typechecks a standalone %s installation",
    async (_, registry, sourceRoot, entryName) => {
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
            const destination = resolve(
              installation,
              "src",
              file.target.slice(1)
            )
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
        install(entryName)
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
                types: ["react", "react-dom"]
              },
              files: [...roots].map((root) => relative(installation, root))
            },
            null,
            2
          )}\n`
        )
        const api = new API({ cwd: installation })
        try {
          const snapshot = await api.updateSnapshot({
            openProjects: [config]
          })
          try {
            const project = snapshot.getProject(config)
            if (!project)
              throw new Error(`Cannot open ${entryName} installation`)
            const diagnostics = await collectProgramDiagnostics(project.program)
            expect(await formatDiagnostics(diagnostics, installation)).toBe("")
          } finally {
            await snapshot.dispose()
          }
        } finally {
          await api.close()
        }
      } finally {
        rmSync(installation, { recursive: true, force: true })
      }
    },
    60_000
  )

  it("provides every registry entry for every component base", () => {
    const names = radixRegistry.items.map((entry) => entry.name).sort()
    for (const registry of [baseRegistry, ariaRegistry]) {
      expect(registry.items.map((entry) => entry.name).sort()).toStrictEqual(
        names
      )
    }
    expect(item(ariaRegistry, "additional-field").dependencies).toContain(
      "@internationalized/date"
    )
  })

  it("emits schema-valid source paths and install targets", () => {
    for (const registry of [radixRegistry, baseRegistry, ariaRegistry]) {
      for (const registryItem of registry.items) {
        for (const file of registryItem.files ?? []) {
          expect(file.path).not.toContain("..")
          expect(file.target).toMatch(/^@(components|hooks|lib)\//u)
        }
      }
    }
  })

  it("derives UI dependencies from imports instead of stale metadata", () => {
    const admin = item(radixRegistry, "admin")

    expect(admin.registryDependencies).toStrictEqual(
      expect.arrayContaining(["checkbox", "separator", "switch", "tabs"])
    )
    expect(admin.registryDependencies).not.toContain("sheet")
    expect(admin.dependencies).toStrictEqual(
      expect.arrayContaining([
        "@better-auth-ui/core@latest",
        "@better-auth-ui/react@latest",
        "@tanstack/react-query",
        "cn"
      ])
    )
  })

  it("follows internal imports into each installable item", () => {
    expect(targets("admin")).toContain("@components/auth/additional-field.tsx")
    const activeSessionsTargets = targets("active-sessions")

    expect(activeSessionsTargets).toContain(
      "@components/auth/reauthentication.tsx"
    )
    expect(activeSessionsTargets).not.toContain(
      "@lib/auth/two-factor-methods.ts"
    )
    expect(activeSessionsTargets).not.toContain(
      "@lib/auth/use-sign-in-continuation.ts"
    )
    expect(targets("username")).toContain(
      "@components/auth/provider-buttons.tsx"
    )
    expect(targets("phone-number")).toContain("@lib/auth/two-factor-methods.ts")
  })

  it("rewrites internal registry URLs for each component base", () => {
    const radixDependencies = item(radixRegistry, "admin").registryDependencies
    const baseDependencies = item(baseRegistry, "admin").registryDependencies

    expect(radixDependencies).toContain(
      "https://better-auth-ui.com/r/radix-nova/user-button.json"
    )
    expect(item(ariaRegistry, "admin").registryDependencies).toContain(
      "https://better-auth-ui.com/r/aria-nova/user-button.json"
    )
    expect(baseDependencies).toContain(
      "https://better-auth-ui.com/r/base-nova/user-button.json"
    )
  })
})
