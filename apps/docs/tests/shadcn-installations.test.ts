import { resolve } from "node:path"
import { visit } from "unist-util-visit"
import { expect, it } from "vitest"
import {
  bases,
  typecheckInstallation
} from "../../../examples/start-shadcn-example/tests/registry-installation"
import { readDocsTree } from "../src/lib/docs-content"

type Framework = "nextjs" | "tanstack-start"
type Plugin = "organization" | "passkey"

// Use the composed MDX so a changed include or a demo-only import can break
// the test. The later route-protection examples are alternative applications.
async function guideFiles(framework: Framework, settings: boolean) {
  const { tree } = await readDocsTree(
    resolve(
      import.meta.dirname,
      `../content/docs/shadcn/integrations/${framework}.mdx`
    )
  )
  const files = new Map<string, string>()
  const commands = new Set<string>()
  let optional = false
  visit(tree, (node) => {
    if (node.type === "heading" && node.depth === 2 && files.size > 0)
      optional = true
    if (node.type !== "code") return
    if (node.lang === "npm" && (!optional || settings)) commands.add(node.value)
    const target = node.meta?.match(/title="([^"]+)"/u)?.[1]
    if (!target || (optional && !(settings && target.includes("settings/"))))
      return
    if (target.startsWith("/") || target.split("/").includes(".."))
      throw new Error(`Invalid guide path ${target}`)
    if (files.has(target)) throw new Error(`Duplicate guide file ${target}`)
    files.set(target, node.value)
  })
  return { files, commands }
}

// Only the first setup uses the default routes. Later examples opt into
// slug-based URLs and custom roles.
async function addPluginFiles(
  files: Map<string, string>,
  framework: Framework,
  plugin: Plugin
) {
  const { tree } = await readDocsTree(
    resolve(import.meta.dirname, `../content/docs/shadcn/plugins/${plugin}.mdx`)
  )
  const required = new Set(["lib/auth.ts", "lib/auth-client.ts"])
  if (plugin === "organization") {
    required.add("components/header.tsx")
    for (const route of ["settings", "organization"]) {
      required.add(
        framework === "nextjs"
          ? `app/${route}/[path]/page.tsx`
          : `routes/${route}/$path.tsx`
      )
    }
  }
  visit(tree, "code", (node) => {
    const target = node.meta?.match(/title="([^"]+)"/u)?.[1]
    if (target && required.delete(target)) files.set(target, node.value)
  })
  expect([...required]).toStrictEqual([])
}

it.each([
  ...bases.flatMap(([base, registry, sourceRoot]) =>
    (["nextjs", "tanstack-start"] as const).flatMap((framework) =>
      (["auth", "settings", "organization", "passkey"] as const).map(
        (entryName) =>
          [base, framework, entryName, registry, sourceRoot] as const
      )
    )
  )
])(
  "typechecks a standalone %s %s %s installation",
  async (_, framework, entryName, registry, sourceRoot) => {
    const settings = entryName !== "auth"
    const { files, commands } = await guideFiles(framework, settings)
    const entries = settings ? ["auth", "settings"] : ["auth"]
    const next = framework === "nextjs"
    const required = [
      "lib/auth-client.ts",
      "components/providers.tsx",
      ...(next
        ? ["app/layout.tsx", "app/page.tsx", "app/auth/[path]/page.tsx"]
        : [
            "routes/__root.tsx",
            "routes/index.tsx",
            "router.tsx",
            "routes/auth/$path.tsx"
          ]),
      ...(settings
        ? [next ? "app/settings/[path]/page.tsx" : "routes/settings/$path.tsx"]
        : [])
    ]
    expect([...files.keys()]).toStrictEqual(expect.arrayContaining(required))
    expect([...commands]).toStrictEqual(
      expect.arrayContaining(
        entries.map((entry) => `npx shadcn@latest add @better-auth-ui/${entry}`)
      )
    )
    if (entryName === "organization" || entryName === "passkey") {
      await addPluginFiles(files, framework, entryName)
      entries.push(entryName)
    }
    expect(
      await typecheckInstallation(registry, sourceRoot, entries, files)
    ).toBe("")
  },
  60_000
)
