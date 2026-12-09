import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { resolve as resolvePath } from "node:path"

const STORYBOOK_BASE_PATH = "/storybook/zaidan/"

const scriptDir = import.meta.dirname
const exampleRoot = resolvePath(scriptDir, "..")
const repoRoot = resolvePath(exampleRoot, "../..")
const storybookOutput = resolvePath(exampleRoot, "storybook-static")
const docsStorybookOutput = resolvePath(
  repoRoot,
  "apps/docs/public/storybook/zaidan"
)

async function runStorybookBuild() {
  const exitCode = await new Promise<number | null>((resolve) => {
    const proc = spawn(
      "bunx",
      [
        "storybook",
        "build",
        "--config-dir",
        ".storybook",
        "--output-dir",
        "storybook-static"
      ],
      {
        cwd: exampleRoot,
        env: {
          ...process.env,
          STORYBOOK_BASE_PATH
        },
        shell: process.platform === "win32",
        stdio: "inherit"
      }
    )

    proc.on("close", resolve)
  })

  if (exitCode !== 0) {
    throw new Error(`Storybook build failed with exit code ${exitCode}`)
  }
}

async function main() {
  await runStorybookBuild()

  rmSync(docsStorybookOutput, { force: true, recursive: true })
  mkdirSync(docsStorybookOutput, { recursive: true })
  cpSync(storybookOutput, docsStorybookOutput, { recursive: true })

  const iframePath = resolvePath(docsStorybookOutput, "iframe.html")

  if (!existsSync(iframePath)) {
    throw new Error(`Expected Storybook iframe at ${iframePath}`)
  }

  console.log(
    `Built Zaidan Storybook at ${docsStorybookOutput} (${STORYBOOK_BASE_PATH})`
  )
}

try {
  await main()
} catch (error) {
  console.error(error)
  process.exit(1)
}
