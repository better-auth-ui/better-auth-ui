import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { valueToEstree } from "estree-util-value-to-estree"
import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier"
import { remarkGfm } from "fumadocs-core/mdx-plugins/remark-gfm"
import { toEstree } from "hast-util-to-estree"
import type { Root } from "mdast"
import type { MdxJsxAttribute, MdxJsxFlowElement } from "mdast-util-mdx-jsx"
import { remark } from "remark"
import remarkRehype from "remark-rehype"
import { visit } from "unist-util-visit"
import type { VFile } from "vfile"
import type {
  TypeTableDocument,
  TypeTableEntry,
  TypeTableSnapshot,
  TypeTableTag
} from "./type-table-data.ts"
import { getTypeTableReference } from "./type-table-reference.ts"

type EstreeNode = ReturnType<typeof valueToEstree>

type TypeTableNode = MdxJsxFlowElement & {
  attributes: MdxJsxFlowElement["attributes"]
}

type TypeTableAttribute = MdxJsxFlowElement["attributes"][number]

const markdownProcessor = remark().use(remarkGfm).use(remarkRehype)

function createObjectExpression(
  properties: [key: string, value: EstreeNode][]
): EstreeNode {
  return {
    type: "ObjectExpression",
    properties: properties.map(([key, value]) => ({
      type: "Property",
      method: false,
      shorthand: false,
      computed: false,
      key: { type: "Literal", value: key },
      kind: "init",
      value
    }))
  }
}

function toExpression(node: Parameters<typeof toEstree>[0]): EstreeNode {
  const program = toEstree(node, { elementAttributeNameCase: "react" })
  const statement = program.body[0]

  if (statement?.type !== "ExpressionStatement") {
    throw new Error("Could not convert type-table content to JSX")
  }

  return statement.expression
}

function renderType(type: string): EstreeNode {
  return toExpression({
    type: "element",
    tagName: "code",
    properties: { className: ["text-fd-foreground"] },
    children: [{ type: "text", value: type }]
  })
}

async function renderMarkdown(markdown: string): Promise<EstreeNode> {
  return toExpression(
    await markdownProcessor.run(markdownProcessor.parse(markdown))
  )
}

function parseTags(tags: TypeTableTag[]): {
  defaultValue?: string
  parameters?: { name: string; description: string }[]
  returns?: string
} {
  const parsed: {
    defaultValue?: string
    parameters?: { name: string; description: string }[]
    returns?: string
  } = {}

  for (const { name, text } of tags) {
    if (name === "default" || name === "defaultValue") {
      parsed.defaultValue = text
      continue
    }

    if (name === "param") {
      const separatorIndex = text.indexOf("-")
      const parameterName =
        separatorIndex === -1
          ? text.trim()
          : text.slice(0, separatorIndex).trim()
      const description =
        separatorIndex === -1 ? "" : text.slice(separatorIndex + 1).trim()

      parsed.parameters ??= []
      parsed.parameters.push({ name: parameterName, description })
      continue
    }

    if (name === "returns") {
      parsed.returns = text
    }
  }

  return parsed
}

async function buildEntry(entry: TypeTableEntry): Promise<EstreeNode> {
  const tags = parseTags(entry.tags)
  const properties: [string, EstreeNode][] = [
    ["type", renderType(entry.simplifiedType)],
    ["typeDescription", renderType(entry.type)],
    ["required", valueToEstree(entry.required)]
  ]

  if (entry.typeHref) {
    properties.push(["typeDescriptionLink", valueToEstree(entry.typeHref)])
  }

  if (tags.defaultValue) {
    properties.push(["default", renderType(tags.defaultValue)])
  }

  if (tags.returns) {
    properties.push(["returns", await renderMarkdown(tags.returns)])
  }

  if (tags.parameters) {
    properties.push([
      "parameters",
      {
        type: "ArrayExpression",
        elements: await Promise.all(
          tags.parameters.map(async (parameter) =>
            createObjectExpression([
              ["name", valueToEstree(parameter.name)],
              ["description", await renderMarkdown(parameter.description)]
            ])
          )
        )
      }
    ])
  }

  if (entry.description) {
    properties.push(["description", await renderMarkdown(entry.description)])
  }

  if (entry.deprecated) {
    properties.push(["deprecated", valueToEstree(true)])
  }

  return createObjectExpression(properties)
}

async function buildTypeProperty(
  document: TypeTableDocument
): Promise<EstreeNode> {
  return createObjectExpression(
    await Promise.all(
      document.entries.map(async (entry): Promise<[string, EstreeNode]> => [
        entry.name,
        await buildEntry(entry)
      ])
    )
  )
}

function expressionAttribute(
  name: string,
  expression: EstreeNode
): MdxJsxAttribute {
  return {
    type: "mdxJsxAttribute",
    name,
    value: {
      type: "mdxJsxAttributeValueExpression",
      value: "",
      data: {
        estree: {
          type: "Program",
          sourceType: "module",
          body: [{ type: "ExpressionStatement", expression }]
        }
      }
    }
  }
}

async function createTypeTableNode(
  document: TypeTableDocument,
  attributes: TypeTableAttribute[]
): Promise<TypeTableNode> {
  return {
    type: "mdxJsxFlowElement",
    name: "TypeTable",
    attributes: [
      {
        type: "mdxJsxAttribute",
        name: "id",
        value: `type-table-${document.id}`
      },
      expressionAttribute("type", await buildTypeProperty(document)),
      ...attributes
    ],
    children: []
  }
}

function inlineCode(value: string) {
  const longest = Math.max(
    0,
    ...Array.from(value.matchAll(/`+/gu), (match) => match[0].length)
  )
  const fence = "`".repeat(longest + 1)
  const content =
    value.startsWith("`") || value.endsWith("`") ? ` ${value} ` : value
  return fence + content + fence
}

function markdownForDocument(document: TypeTableDocument) {
  const fields = document.entries
  if (fields.length === 0) return document.description ?? "No named fields."
  // One long client type should not pad every row in the exported document.
  const rows = fields.map((field) => {
    const cells = [
      inlineCode(field.name),
      inlineCode(field.type),
      field.required ? "Yes" : "No",
      field.description
    ].map((text) =>
      text
        .replaceAll(/\s*\n\s*/gu, " ")
        .replaceAll(/(?<!\\)\|/gu, String.raw`\|`)
    )
    return `| ${cells.join(" | ")} |`
  })
  return [
    "| Field | Type | Required | Description |",
    "| --- | --- | --- | --- |",
    ...rows
  ].join("\n")
}

function hashSource(source: string): string {
  return createHash("sha256").update(source).digest("hex")
}

export function remarkStaticTypeTable(
  snapshot: TypeTableSnapshot,
  workspaceRoot: string
) {
  const sourceHashes = new Map<string, Promise<string>>()

  return async (tree: Root, file: VFile): Promise<void> => {
    const queue: Promise<void>[] = []

    visit(tree, "mdxJsxFlowElement", (visitedNode) => {
      const node = visitedNode as TypeTableNode
      if (node.name !== "type-table") return undefined

      queue.push(
        (async () => {
          const { key, sourcePath } = getTypeTableReference(
            node,
            file,
            workspaceRoot
          )
          const snapshotEntry = snapshot.tables[key]

          if (!snapshotEntry) {
            throw new Error(
              `${file.path}: no static type table for ${key}. Run bun run type-tables:generate in apps/docs.`
            )
          }

          let sourceHash = sourceHashes.get(sourcePath)
          if (!sourceHash) {
            sourceHash = readFile(sourcePath, "utf8").then(hashSource)
            sourceHashes.set(sourcePath, sourceHash)
          }

          if ((await sourceHash) !== snapshotEntry.sourceHash) {
            throw new Error(
              `${file.path}: static type table for ${key} is stale. Run bun run type-tables:generate in apps/docs.`
            )
          }

          const passthroughAttributes = node.attributes.filter(
            (attribute) =>
              attribute.type !== "mdxJsxAttribute" ||
              (attribute.name !== "path" && attribute.name !== "name")
          )
          const children = await Promise.all(
            snapshotEntry.documents.map((document) =>
              createTypeTableNode(document, passthroughAttributes)
            )
          )

          replaceSource(
            file,
            node,
            snapshotEntry.documents.map(markdownForDocument).join("\n\n"),
            "markdown"
          )
          Object.assign(node, { type: "root", children })
        })()
      )

      return "skip"
    })

    await Promise.all(queue)
  }
}
