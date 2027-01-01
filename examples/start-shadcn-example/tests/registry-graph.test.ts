import { describe, expect, it } from "vitest"
import {
  inspectInstallation,
  registryProjection
} from "../scripts/compare-installation"
import {
  ariaExampleRoot,
  ariaRegistry,
  baseRegistry,
  bases,
  item,
  radixRegistry,
  typecheckInstallation
} from "./registry-installation"

const targets = (name: string) =>
  item(radixRegistry, name).files?.map((file) => file.target) ?? []

describe("React registry import graph", () => {
  it.each(bases)(
    "typechecks a standalone %s installation",
    async (_, registry, sourceRoot) => {
      expect(await typecheckInstallation(registry, sourceRoot, ["auth"])).toBe(
        ""
      )
    },
    60_000
  )
  it("typechecks Aria with all plugins", async () => {
    expect(
      await typecheckInstallation(ariaRegistry, ariaExampleRoot, ["all"])
    ).toBe("")
  }, 60_000)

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

const registryFixture = (name: string) => ({
  name,
  type: "registry:component",
  registryDependencies: [
    "button",
    `https://better-auth-ui.com/r/base-nova/${name === "auth" ? "shared" : "auth"}.json`
  ],
  files: [
    {
      path: `${name}.tsx`,
      type: "registry:component",
      target: `@components/auth/${name}.tsx`,
      content: `export const name = "${name}"`
    },
    {
      path: "button.tsx",
      type: "registry:ui",
      target: "@components/ui/button.tsx",
      content: "export {}"
    }
  ]
})

describe("consumer installations", () => {
  it("keeps lazy, type-only, test and implicit imports when the runtime omits an entire feature", () => {
    const files = new Map([
      ["src/routes/app.ts", 'export {Button} from "@/components/auth/button"'],
      [
        "src/components/auth/button.tsx",
        'import type {State} from "../../lib/auth/state.js"\nexport const Button=()=>import("./menu")'
      ],
      ["src/components/auth/menu/index.tsx", 'export * from "../button"'],
      ["src/lib/auth/state.ts", "export type State = string"],
      [
        "src/lib/auth/plugin.ts",
        'declare module "auth" { interface Plugins {} }'
      ],
      ["tests/views.tsx", 'import "@/components/auth/teams"'],
      ["src/components/auth/teams.ts", 'import "./row"'],
      ["src/components/auth/row.tsx", "export {}"],
      ["src/components/auth/billing.tsx", 'import "./price"'],
      ["src/components/auth/price.ts", "export {}"]
    ])
    expect(
      inspectInstallation(files, ["src/lib/auth/plugin.ts", "tests/views.tsx"])
    ).toStrictEqual({
      runtime: [
        "src/components/auth/button.tsx",
        "src/components/auth/menu/index.tsx",
        "src/lib/auth/plugin.ts",
        "src/lib/auth/state.ts"
      ],
      tests: ["src/components/auth/row.tsx", "src/components/auth/teams.ts"],
      preserved: [],
      unreferenced: [
        "src/components/auth/billing.tsx",
        "src/components/auth/price.ts"
      ],
      dynamic: []
    })
    const partial = inspectInstallation(
      files,
      ["src/lib/auth/plugin.ts"],
      ["src/components/auth/billing.tsx"]
    )
    expect(partial.preserved).toStrictEqual([
      "src/components/auth/billing.tsx",
      "src/components/auth/price.ts"
    ])
    expect(partial.unreferenced).toStrictEqual([])
    files.set(
      "src/routes/app.ts",
      "export const load = (name:string) => import(name)"
    )
    expect(inspectInstallation(files, []).dynamic).toStrictEqual([
      "src/routes/app.ts"
    ])
    files.set(
      "src/routes/app.ts",
      'const pages = import.meta.glob("./pages/*.tsx")'
    )
    expect(inspectInstallation(files, []).dynamic).toStrictEqual([
      "src/routes/app.ts"
    ])
    files.set(
      "src/routes/app.ts",
      'const icons = import.meta.glob("./assets/*.{png,svg}")'
    )
    expect(inspectInstallation(files, []).dynamic).toStrictEqual([])
    files.delete("src/components/auth/row.tsx")
    expect(() => inspectInstallation(files, [])).toThrow("Missing ./row")
    expect(() =>
      inspectInstallation(files, ["src/lib/auth/missing.ts"])
    ).toThrow("Missing entry point")
  })

  it("limits the proposed update to selected registry items and their transitive dependencies", () => {
    expect([
      ...registryProjection(["auth"], registryFixture).keys()
    ]).toStrictEqual([
      "src/components/auth/auth.tsx",
      "src/components/auth/shared.tsx"
    ])
    expect(() => registryProjection(["../outside"], registryFixture)).toThrow(
      "Invalid registry item"
    )
    expect(() =>
      registryProjection(["auth"], (name) => ({
        ...registryFixture(name),
        files: [
          {
            path: "test.tsx",
            type: "registry:component",
            target: "@components/auth/item.tsx",
            content: name
          }
        ]
      }))
    ).toThrow("Conflicting definitions")
  })
})
