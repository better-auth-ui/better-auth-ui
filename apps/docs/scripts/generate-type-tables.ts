import { createHash } from "node:crypto"
import { readFile, readdir, writeFile } from "node:fs/promises"
import { relative, resolve } from "node:path"
import { createGenerator, createProject } from "fumadocs-typescript"
import { visit } from "unist-util-visit"

import { readDocsTree } from "../src/lib/docs-content"
import {
  type TypeTableSnapshot,
  transformTypeTableEntry
} from "../src/lib/type-table-data"
import { getTypeTableReference } from "../src/lib/type-table-reference"

const docsRoot = resolve(import.meta.dirname, "..")
const workspaceRoot = resolve(docsRoot, "../..")
const contentRoot = resolve(docsRoot, "content/docs")
const outputPath = resolve(docsRoot, "type-table-snapshot.json")

type TypeTableReference = {
  key: string
  name: string
  sourcePath: string
}

async function findMdxFiles(directory: string): Promise<string[]> {
  const files: string[] = []

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)

    if (entry.isDirectory()) {
      files.push(...(await findMdxFiles(path)))
    } else if (entry.name.endsWith(".mdx")) {
      files.push(path)
    }
  }

  return files.sort()
}

async function collectReferences(): Promise<Map<string, TypeTableReference>> {
  const references = new Map<string, TypeTableReference>()
  for (const mdxPath of await findMdxFiles(contentRoot)) {
    const { tree, file } = await readDocsTree(mdxPath)
    visit(tree, "mdxJsxFlowElement", (node) => {
      if (node.name !== "type-table") return
      const reference = getTypeTableReference(node, file, workspaceRoot)
      references.set(reference.key, reference)
    })
  }

  return new Map(
    [...references].sort(([left], [right]) => left.localeCompare(right))
  )
}

const references = await collectReferences()
const sources = new Map<string, string>()
const snapshot: TypeTableSnapshot = { version: 1, tables: {} }

async function readSource(sourcePath: string): Promise<string> {
  const cached = sources.get(sourcePath)
  if (cached !== undefined) return cached

  const source = await readFile(sourcePath, "utf8")
  sources.set(sourcePath, source)
  return source
}

console.info(`Generating ${references.size} type tables`)

// fumadocs-typescript runs the TypeScript 7 native compiler in a child
// process through `typescript/sync`. That API needs Node, not Bun.
const project = await createProject()

try {
  const generator = createGenerator({ project })
  let completed = 0

  for (const [key, reference] of references) {
    const source = await readSource(reference.sourcePath)
    const pathFromDocsRoot = relative(docsRoot, reference.sourcePath)
    const documents = await generator.generateDocumentation(
      { path: pathFromDocsRoot, content: source },
      reference.name,
      { transform: transformTypeTableEntry }
    )

    if (documents.length === 0) {
      throw new Error(
        `${reference.name} is not exported from ${pathFromDocsRoot}`
      )
    }

    snapshot.tables[key] = {
      documents,
      sourceHash: createHash("sha256").update(source).digest("hex")
    }
    completed += 1

    if (completed % 25 === 0 || completed === references.size) {
      console.info(`Generated ${completed}/${references.size} type tables`)
    }
  }
} finally {
  project.close()
}

await writeFile(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`)
console.info(`Wrote ${relative(process.cwd(), outputPath)}`)
