import { readFile, readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { remark } from "remark"
import { visit } from "unist-util-visit"
import { libraries, libraryLinks } from "../src/lib/libraries.ts"

const root = resolve(import.meta.dirname, "../dist/client")
const reference = await readFile(resolve(root, "llms-full.txt"), "utf8")
const pages = new Set(
  Array.from(
    reference.matchAll(/^# .+ \((\/docs(?:\/[^)\s]+)?)\)$/gmu),
    (match) => match[1]
  )
)

if (
  /<(?:type-table|MutationPage|DocVariant|DocsLibraryCards)\b|file=<rootDir>|doc-variant=/u.test(
    reference
  )
) {
  throw new Error("Unresolved documentation directive in llms-full.txt")
}
if (/\/\*\s*params\s*\*\//u.test(reference)) {
  throw new Error("Unresolved mutation payload in llms-full.txt")
}

const intro = await readFile(resolve(root, "docs/index.md"), "utf8")
const links = new Set<string>()
visit(remark().parse(intro), "link", (node) => {
  if (!node.url.startsWith("/docs/")) return
  const path = node.url.split(/[?#]/u, 1)[0]
  if (!path || !pages.has(path))
    throw new Error(`Broken introduction link: ${node.url}`)
  links.add(path)
})
for (const library of libraries) {
  for (const { href } of libraryLinks(library)) {
    if (!links.has(href)) throw new Error(`Missing installation link: ${href}`)
  }
}

for (const framework of ["react", "solid"]) {
  const section = `docs/${framework}/mutations`
  const source = resolve(import.meta.dirname, "../content", section)
  for (const name of await readdir(source)) {
    if (!name.endsWith(".mdx") || name === "index.mdx") continue
    const path = `${section}/${name.slice(0, -4)}`
    const markdown = await readFile(resolve(root, `${path}.md`), "utf8")
    if (!pages.has(`/${path}`) || !reference.includes(markdown.trim())) {
      throw new Error(`Missing mutation reference: ${path}`)
    }
    if (!/^\| .+\| (?:Yes|No) +\|/mu.test(markdown)) {
      throw new Error(`Missing parameter fields: ${path}`)
    }
  }
}
