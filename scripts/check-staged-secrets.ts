import { spawnSync } from "bun"
import process from "node:process"
import { lintSource } from "@secretlint/core"
import { creator } from "@secretlint/secretlint-rule-preset-recommend"

function git(...args: string[]): string {
  const result = spawnSync(["git", ...args], {
    stdout: "pipe",
    stderr: "inherit"
  })
  if (result.exitCode !== 0) {
    process.stderr.write("Cannot read the Git index.\n")
    process.exitCode = 1
    return ""
  }
  return result.stdout.toString()
}

const changes = git(
  "diff",
  "--cached",
  "--numstat",
  "-z",
  "--no-renames",
  "--no-ext-diff",
  "--no-textconv",
  "--ignore-submodules=all",
  "--diff-filter=AMT"
)
for (const record of changes.split("\0")) {
  if (record.length === 0 || record.startsWith("-\t")) continue
  const filePath = record.split("\t").slice(2).join("\t")
  const content = git("cat-file", "blob", `:${filePath}`)
  const result = await lintSource({
    source: { content, filePath, contentType: "text" },
    options: {
      maskSecrets: true,
      config: { rules: [{ id: creator.meta.id, rule: creator }] }
    }
  })
  for (const message of result.messages) {
    process.stderr.write(
      `${filePath}:${message.loc.start.line} possible secret (${message.ruleId})\n`
    )
    process.exitCode = 1
  }
}
