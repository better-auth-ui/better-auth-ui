import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { API } from "@typescript/native/unstable/async"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { rewriteRelativeImportExtensionsInDeclarations } from "../../../tools/vite/rewrite-declarations"

const fixtureNames = [
  "index.d.ts",
  "config.shared.d.ts",
  "config/index.d.ts",
  "view-paths.d.ts",
  "helpers.d.mts",
  "legacy.d.cts"
]

let directory: string
let api: API
let files: Set<string>
let counter = 0

async function rewrite(content: string, fileName = `case-${counter++}.d.ts`) {
  const filePath = resolve(directory, fileName)
  await writeFile(filePath, content)
  const snapshot = await api.updateSnapshot({
    openFiles: [filePath],
    fileChanges: { changed: [filePath] }
  })
  try {
    const project = await snapshot.getDefaultProjectForFile(filePath)
    const source = await project?.program.getSourceFile(filePath)
    if (!source) throw new Error(`Cannot load ${filePath}`)
    return rewriteRelativeImportExtensionsInDeclarations(
      filePath,
      content,
      source,
      new Set([...files, filePath])
    )
  } finally {
    await snapshot.dispose()
  }
}

beforeAll(async () => {
  directory = await mkdtemp(resolve(tmpdir(), "declaration-imports-"))
  await mkdir(resolve(directory, "config"), { recursive: true })
  for (const name of fixtureNames) {
    await writeFile(resolve(directory, name), "export {}\n")
  }
  files = new Set(fixtureNames.map((name) => resolve(directory, name)))
  api = new API({ cwd: directory })
})

afterAll(async () => {
  await api.close()
  await rm(directory, { recursive: true, force: true })
})

describe("declaration module resolution", () => {
  it("resolves files, directory indexes and runtime module extensions", async () => {
    const content = `export * from './config';
import type { View } from './view-paths';
type Helper = import('./helpers').Helper;
import legacy = require('./legacy');
`
    expect(await rewrite(content)).toBe(`export * from './config/index.js';
import type { View } from './view-paths.js';
type Helper = import('./helpers.mjs').Helper;
import legacy = require('./legacy.cjs');
`)
  })

  it("rewrites augmentations and parent-directory imports", async () => {
    const content = `declare module '../view-paths' { interface View { custom: string } } export * from '..';`
    expect(await rewrite(content, "config/index.d.ts")).toBe(
      `declare module '../view-paths.js' { interface View { custom: string } } export * from '../index.js';`
    )
  })

  it("leaves bare imports, explicit extensions, comments and string literal types intact", async () => {
    const content = `import type { View } from 'external';
export * from './view-paths.js';
export * from './types.d.ts';
declare module 'external' { interface Extension {} }
type Example = "export * from './missing'";
/** import('./missing').Example */
`
    expect(await rewrite(content)).toBe(content)
  })

  it("rejects unresolved extensionless imports instead of shipping invented paths", async () => {
    await expect(rewrite(`export * from './missing';`)).rejects.toThrow(Error)
  })

  it("resolves dotted basenames", async () => {
    expect(await rewrite(`export * from './config.shared';`)).toBe(
      `export * from './config.shared.js';`
    )
  })

  it("is idempotent", async () => {
    const once = await rewrite(
      `export * from './config'; type View = import('./view-paths').View;`
    )
    expect(await rewrite(once)).toBe(once)
  })
})
