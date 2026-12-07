import { readFile } from "node:fs/promises"
import { relative } from "node:path"
import type { Diagnostic, Program } from "@typescript/native/unstable/async"

const categories = ["warning", "error", "suggestion", "message"] as const

/** Collect the diagnostics that `tsc --noEmit` reports for a program. */
export async function collectProgramDiagnostics(program: Program) {
  return [
    ...(await program.getConfigFileParsingDiagnostics()),
    ...(await program.getProgramDiagnostics()),
    ...(await program.getSyntacticDiagnostics()),
    ...(await program.getGlobalDiagnostics()),
    ...(await program.getSemanticDiagnostics())
  ]
}

/** Format diagnostics with file, line, and column, relative to `directory`. */
export async function formatDiagnostics(
  diagnostics: readonly Diagnostic[],
  directory: string
) {
  const sources = new Map<string, string>()
  const lines = []
  for (const diagnostic of diagnostics) {
    let location = "<program>"
    if (diagnostic.fileName) {
      let source = sources.get(diagnostic.fileName)
      if (source === undefined) {
        source = await readFile(diagnostic.fileName, "utf8")
        sources.set(diagnostic.fileName, source)
      }
      const before = source.slice(0, diagnostic.pos)
      const line = before.split("\n").length
      const column = diagnostic.pos - before.lastIndexOf("\n")
      location = `${relative(directory, diagnostic.fileName)}:${line}:${column}`
    }
    lines.push(
      `${location} - ${categories[diagnostic.category]} TS${diagnostic.code}: ${diagnostic.text}`
    )
  }
  return lines.join("\n")
}
