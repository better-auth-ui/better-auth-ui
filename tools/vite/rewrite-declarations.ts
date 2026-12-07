import { readdir, readFile, writeFile } from "node:fs/promises"
import { dirname, extname, resolve } from "node:path"
import {
  isExportDeclaration,
  isExternalModuleReference,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isModuleDeclaration,
  isStringLiteral
} from "@typescript/native/unstable/ast"
import type {
  Node,
  SourceFile,
  StringLiteral
} from "@typescript/native/unstable/ast"
import { API } from "@typescript/native/unstable/async"

/** Visit module specifiers without touching comments or ordinary string literals. */
export function declarationSpecifiers(source: SourceFile) {
  const specifiers: StringLiteral[] = []
  const visit = (node: Node) => {
    if (
      (isImportDeclaration(node) || isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      isStringLiteral(node.moduleSpecifier)
    )
      specifiers.push(node.moduleSpecifier)
    else if (
      isImportTypeNode(node) &&
      isLiteralTypeNode(node.argument) &&
      isStringLiteral(node.argument.literal)
    )
      specifiers.push(node.argument.literal)
    else if (isModuleDeclaration(node) && isStringLiteral(node.name))
      specifiers.push(node.name)
    else if (
      isExternalModuleReference(node) &&
      isStringLiteral(node.expression)
    )
      specifiers.push(node.expression)
    node.forEachChild(visit)
  }
  visit(source)
  return specifiers
}

function resolveSpecifier(
  filePath: string,
  specifier: string,
  files: ReadonlySet<string>
) {
  if (
    !(
      specifier.startsWith("./") ||
      specifier.startsWith("../") ||
      specifier === "." ||
      specifier === ".."
    )
  )
    return specifier
  // Already explicit runtime/declaration/asset paths retain their meaning.
  if (/\.(?:[cm]?js|jsx|[cm]?ts|tsx|json)$/u.test(specifier)) return specifier
  const target = resolve(dirname(filePath), specifier)
  const extensions = [
    [".d.ts", ".js"],
    [".d.mts", ".mjs"],
    [".d.cts", ".cjs"]
  ] as const
  for (const [declaration, runtime] of extensions) {
    if (files.has(`${target}${declaration}`)) return `${specifier}${runtime}`
  }
  for (const [declaration, runtime] of extensions) {
    if (files.has(resolve(target, `index${declaration}`)))
      return `${specifier.replace(/\/$/u, "")}/index${runtime}`
  }
  if (extname(specifier)) return specifier
  throw new Error(
    `Cannot resolve declaration import ${JSON.stringify(specifier)} in ${filePath}`
  )
}

export function rewriteRelativeImportExtensionsInDeclarations(
  filePath: string,
  content: string,
  source: SourceFile,
  files: ReadonlySet<string>
): string {
  let rewritten = content
  // Replace from right to left so original source positions stay valid.
  for (const node of declarationSpecifiers(source).sort(
    (a, b) => b.getStart(source) - a.getStart(source)
  )) {
    const replacement = resolveSpecifier(filePath, node.text, files)
    if (replacement !== node.text) {
      rewritten =
        rewritten.slice(0, node.getStart(source) + 1) +
        replacement +
        rewritten.slice(node.getEnd() - 1)
    }
  }
  return rewritten
}

/** Rewrite relative declaration imports under `root` to their runtime extensions. */
export async function rewriteDeclarations(root: string) {
  const files = new Set<string>()
  for (const entry of await readdir(root, { recursive: true })) {
    if (
      entry.endsWith(".d.ts") ||
      entry.endsWith(".d.mts") ||
      entry.endsWith(".d.cts")
    )
      files.add(resolve(root, entry))
  }
  if (files.size === 0) return

  const api = new API({ cwd: root })
  try {
    const snapshot = await api.updateSnapshot({ openFiles: [...files] })
    for (const file of files) {
      const project = await snapshot.getDefaultProjectForFile(file)
      const source = await project?.program.getSourceFile(file)
      if (!source) throw new Error(`Cannot load declaration file ${file}`)
      const content = await readFile(file, "utf8")
      const rewritten = rewriteRelativeImportExtensionsInDeclarations(
        file,
        content,
        source,
        files
      )
      if (rewritten !== content) await writeFile(file, rewritten)
    }
  } finally {
    await api.close()
  }
}

if (import.meta.main) {
  await rewriteDeclarations(resolve(process.argv[2] ?? "dist"))
}
