import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, resolve } from "node:path"
import { describe, expect, it } from "vitest"

const exampleRoot = resolve(import.meta.dirname, "..")
const dialogPath = "components/auth/organization/invite-member-dialog.tsx"

describe("shadcn source sync", () => {
  it("preserves primitive-specific consumers while updating shared sources", () => {
    const fixture = mkdtempSync(resolve(tmpdir(), "auth-ui-source-sync-"))
    const radix = resolve(fixture, "examples/start-shadcn-example")
    const base = resolve(fixture, "examples/start-shadcn-baseui-example/src")
    const aria = resolve(fixture, "examples/start-shadcn-aria-example/src")
    const docs = resolve(fixture, "apps/docs/src")
    const next = resolve(fixture, "examples/next-shadcn-example/src")
    const mirrors = [docs, next]

    try {
      for (const path of ["components/auth", "components/ui", "lib/auth"]) {
        cpSync(resolve(exampleRoot, "src", path), resolve(radix, "src", path), {
          recursive: true
        })
      }
      for (const path of ["components/auth", "components/ui", "lib/auth"]) {
        cpSync(
          resolve(exampleRoot, "../start-shadcn-baseui-example/src", path),
          resolve(base, path),
          { recursive: true }
        )
      }
      for (const path of ["components/auth", "lib/auth"]) {
        cpSync(
          resolve(exampleRoot, "../start-shadcn-aria-example/src", path),
          resolve(aria, path),
          { recursive: true }
        )
      }
      const ariaSources = new Map(
        readdirSync(aria, { recursive: true, encoding: "utf8" })
          .filter((path) => /\.tsx?$/u.test(path))
          .map((path) => [path, readFileSync(resolve(aria, path))])
      )
      const ariaDialog = readFileSync(resolve(aria, dialogPath))
      const ariaPlacement = readFileSync(resolve(aria, "lib/auth/aria.ts"))
      const script = resolve(radix, "scripts/sync-consumers.sh")
      mkdirSync(dirname(script), { recursive: true })
      cpSync(resolve(exampleRoot, "scripts/sync-consumers.sh"), script)

      const originalBaseDialog = readFileSync(resolve(base, dialogPath))
      const originalRadixDialog = readFileSync(
        resolve(radix, "src", dialogPath)
      )
      expect(originalBaseDialog.equals(originalRadixDialog)).toBe(false)

      const uiPath = "components/ui/sync-fixture.ts"
      const baseUiContent = Buffer.from("export const primitive = 'base'\n")
      const radixUiContent = Buffer.from("export const primitive = 'radix'\n")
      writeFileSync(resolve(base, uiPath), baseUiContent)
      writeFileSync(resolve(radix, "src", uiPath), radixUiContent)
      mkdirSync(resolve(docs, "components/ui"), { recursive: true })
      writeFileSync(resolve(docs, "components/ui/deleted-fixture.ts"), "")
      const nextUiPath = "components/ui/next-fixture.ts"
      const nextUiContent = Buffer.from('"use client"\n')
      mkdirSync(resolve(next, "components/ui"), { recursive: true })
      writeFileSync(resolve(next, nextUiPath), nextUiContent)

      const sharedPath = "lib/auth/sync-fixture.ts"
      const sharedContent = Buffer.from("export const updated = true\n")
      writeFileSync(resolve(radix, "src", sharedPath), sharedContent)
      for (const target of [base, aria, ...mirrors]) {
        mkdirSync(resolve(target, "lib/auth"), { recursive: true })
        writeFileSync(
          resolve(target, sharedPath),
          Buffer.from("export const updated = false\n")
        )
        writeFileSync(
          resolve(target, "lib/auth/deleted-fixture.ts"),
          Buffer.alloc(0)
        )
      }

      // Run twice to catch overrides that only survive the first copy.
      for (let run = 0; run < 2; run++) {
        execFileSync("bash", [script], { stdio: "pipe" })
        expect(readFileSync(resolve(base, dialogPath))).toStrictEqual(
          originalBaseDialog
        )
        for (const [path, content] of ariaSources) {
          expect(readFileSync(resolve(aria, path)), path).toStrictEqual(content)
        }
        expect(readFileSync(resolve(aria, dialogPath))).toStrictEqual(
          ariaDialog
        )
        expect(readFileSync(resolve(aria, "lib/auth/aria.ts"))).toStrictEqual(
          ariaPlacement
        )
        expect(readFileSync(resolve(docs, dialogPath))).toStrictEqual(
          originalBaseDialog
        )
        expect(readFileSync(resolve(next, dialogPath))).toStrictEqual(
          originalRadixDialog
        )
        expect(readFileSync(resolve(docs, uiPath))).toStrictEqual(baseUiContent)
        // Next.js keeps its own upstream ui files.
        expect(existsSync(resolve(next, uiPath))).toBe(false)
        expect(readFileSync(resolve(next, nextUiPath))).toStrictEqual(
          nextUiContent
        )
        expect(
          existsSync(resolve(docs, "components/ui/deleted-fixture.ts"))
        ).toBe(false)
        for (const target of [base, aria, ...mirrors]) {
          expect(readFileSync(resolve(target, sharedPath))).toStrictEqual(
            sharedContent
          )
          expect(
            existsSync(resolve(target, "lib/auth/deleted-fixture.ts"))
          ).toBe(false)
        }
      }
    } finally {
      rmSync(fixture, { recursive: true, force: true })
    }
  }, 30_000)
})
