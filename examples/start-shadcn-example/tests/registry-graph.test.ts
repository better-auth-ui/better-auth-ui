import { describe, expect, it } from "vitest"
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
