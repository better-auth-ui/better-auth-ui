import { resolve } from "node:path"
import { visit } from "unist-util-visit"
import { expect, it } from "vitest"
import {
  bases,
  typecheckInstallation
} from "../../../examples/start-shadcn-example/tests/registry-installation"
import { readDocsTree } from "../src/lib/docs-content"

type Framework = "nextjs" | "tanstack-start"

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

it.each([
  ...bases.flatMap(([base, registry, sourceRoot]) =>
    (["nextjs", "tanstack-start"] as const).flatMap((framework) =>
      (["auth", "settings"] as const).map(
        (entryName) =>
          [base, framework, entryName, registry, sourceRoot] as const
      )
    )
  )
])(
  "typechecks a standalone %s %s %s installation",
  async (_, framework, entryName, registry, sourceRoot) => {
    const settings = entryName === "settings"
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
    expect(
      await typecheckInstallation(registry, sourceRoot, entries, files)
    ).toBe("")
  },
  60_000
)
