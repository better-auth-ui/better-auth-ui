import { createHash } from "node:crypto"
import { readFile, readdir, writeFile } from "node:fs/promises"
import { relative, resolve } from "node:path"
import { createGenerator, createProject } from "fumadocs-typescript"
import { isTypeAliasDeclaration, type SourceFile } from "tsrs/ast"
import { API } from "tsrs/async"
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

// Better Auth exposes these two client inputs as open records. Read their
// concrete fields from the same plugin schemas the server validates.
const endpointBodies = new Map<string, readonly [string, string]>([
  ["SignInEmailOtpParams", ["emailOTP", "signInEmailOTP"]],
  ["VerifyPhoneNumberParams", ["phoneNumber", "verifyPhoneNumber"]]
] as const)

function isMutation(reference: TypeTableReference) {
  return (
    reference.sourcePath.endsWith("-mutation.ts") &&
    reference.name.endsWith("Params")
  )
}

function mutationInput(
  reference: TypeTableReference,
  source: string,
  sourceFile: SourceFile
) {
  const { name } = reference
  const declaration = sourceFile.statements
    .filter(isTypeAliasDeclaration)
    .find((node) => node.name.text === name)
  if (!declaration) throw new Error(`Cannot find ${reference.key}`)

  // Resolve TAuthClient against the plugin's client, then unwrap optional
  // inputs so the table describes the fields an application can supply.
  const clients = declaration.typeParameters?.map((parameter) => {
    const client = parameter.defaultType ?? parameter.constraint
    if (!client) throw new Error(`Missing client type for ${reference.key}`)
    return client.getText(sourceFile)
  })
  let input =
    clients && clients.length > 0 ? `${name}<${clients.join(", ")}>` : name
  const endpoint = endpointBodies.get(name)
  if (endpoint) {
    const [plugin, method] = endpoint
    input = `import("zod").infer<ReturnType<typeof import("better-auth/plugins").${plugin}>["endpoints"]["${method}"]["options"]["body"]>`
  }
  return `${source}\nexport type ResolvedInput = NonNullable<${input}>\n`
}

const api = new API({ cwd: workspaceRoot })
try {
  const files = [...references.values()]
    .filter((reference) => isMutation(reference))
    .map((reference) => reference.sourcePath)
  const inputs = await api.createSnapshot({ openFiles: files })
  const generator = createGenerator({ project })
  let completed = 0

  for (const [key, reference] of references) {
    const source = await readSource(reference.sourcePath)
    const pathFromDocsRoot = relative(docsRoot, reference.sourcePath)
    const mutation = isMutation(reference)
    let content = source
    if (mutation) {
      const owner = await inputs.getDefaultProjectForFile(reference.sourcePath)
      const file = await owner?.program.getSourceFile(reference.sourcePath)
      if (!file) throw new Error(`Cannot load ${reference.key}`)
      content = mutationInput(reference, source, file)
    }
    const documents = await generator.generateDocumentation(
      { path: pathFromDocsRoot, content },
      mutation ? "ResolvedInput" : reference.name,
      { transform: transformTypeTableEntry }
    )

    if (documents.length === 0) {
      throw new Error(
        `${reference.name} is not exported from ${pathFromDocsRoot}`
      )
    }

    if (mutation) {
      for (const document of documents) {
        if (document.entries.length === 0)
          throw new Error(`Missing parameter fields for ${key}`)
        document.name = reference.name
        document.id = document.id.replace(
          /-ResolvedInput$/u,
          `-${reference.name}`
        )
      }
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
  await api.close()
}

await writeFile(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`)
console.info(`Wrote ${relative(process.cwd(), outputPath)}`)
