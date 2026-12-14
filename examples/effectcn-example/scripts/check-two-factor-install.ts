import assert from "node:assert/strict"
import { execFile, type ExecFileOptions } from "node:child_process"
import { once } from "node:events"
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"

function exec(command: string, args: string[], options: ExecFileOptions = {}) {
  return new Promise<void>((resolve, reject) => {
    execFile(
      command,
      args,
      { ...options, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) {
          const failure = new Error(error.message, { cause: error })
          Object.assign(failure, { stdout, stderr })
          reject(failure)
        } else {
          resolve()
        }
      }
    )
  })
}
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-two-factor-cli-"))
const auth = "./src/components/auth"
const challenge = `${auth}/security-two-factor-challenge/two-factor-challenge`
const settings = `${auth}/security-two-factor/two-factor-settings`
const group = `${auth}/two-factor-plugin`
const cases = [
  {
    item: "two-factor-challenge",
    imports: `import { TwoFactorChallenge } from "${challenge}"`,
    views: "[TwoFactorChallenge]",
    dependency: "security-two-factor-challenge/challenge-card"
  },
  {
    item: "two-factor-settings",
    imports: `import { TwoFactorSettings } from "${settings}"`,
    views: "[TwoFactorSettings]",
    dependency: "security-two-factor/contract"
  },
  {
    item: "two-factor-plugin",
    imports: `import { TwoFactorChallenge, TwoFactorSettings, twoFactorPlugin, hasTwoFactorPlugin } from "${group}"
import { isTwoFactorRedirect, storeTwoFactorMethods } from "./src/lib/auth/two-factor-methods"
if (!isTwoFactorRedirect({ twoFactorRedirect: true })) throw new Error("Missing pending challenge")
storeTwoFactorMethods(["totp"])`,
    views: "[TwoFactorChallenge, TwoFactorSettings]",
    dependency: "security-two-factor/dialog"
  }
]
const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

try {
  const registry = join(scratch, "registry")
  await exec(process.execPath, [
    join(example, "scripts/build-registry.ts"),
    "--local",
    registry
  ])
  const bin = join(scratch, "bin")
  await mkdir(bin)
  // Same offline package-manager contract as the Organization CLI check. shadcn
  // installs the item graph; only version-validated, locked npm packages are supplied.
  await writeFile(
    join(bin, "npm"),
    `#!/usr/bin/env node
const assert = require('node:assert/strict')
const {join} = require('node:path')
const [cmd, delimiter, ...specs] = process.argv.slice(2)
assert.equal(cmd, 'install'); assert.equal(delimiter, '--'); assert.ok(specs.length)
for (const spec of specs) {
  const split = spec.lastIndexOf('@'); assert.ok(split > 0)
  const name = spec.slice(0, split), version = spec.slice(split + 1)
  assert.equal(require(join(process.cwd(), 'package.json')).dependencies[name], version)
  assert.equal(require(join(process.cwd(), 'node_modules', name, 'package.json')).version, name === '@better-auth-ui/effect-ui' ? '1.7.35' : version)
  require('node:fs').appendFileSync(join(process.cwd(), 'requested.txt'), spec + '\\n')
}
`,
    { mode: 0o755 }
  )
  const mirror = createServer((req, res) => {
    if (req.url !== "/r/colors/neutral.json") {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        inlineColors: { light: {}, dark: {} },
        cssVars: {},
        inlineColorsTemplate: "",
        cssVarsTemplate: ""
      })
    )
  })
  mirror.listen(0, "127.0.0.1")
  await once(mirror, "listening")
  try {
    const address = mirror.address()
    assert.ok(address && typeof address !== "string")
    const env = {
      PATH: `${bin}${delimiter}${process.env["PATH"]}`,
      HOME: scratch,
      REGISTRY_URL: `http://127.0.0.1:${address.port}/r`,
      NO_COLOR: "1"
    }
    const cli = join(modules, "shadcn/dist/index.js")
    const tsc = join(modules, ".bin/tsc")
    const manifest: unknown = JSON.parse(
      await readFile(join(modules, "shadcn/package.json"), "utf8")
    )
    assert.ok(manifest && typeof manifest === "object" && "version" in manifest)
    assert.equal(manifest.version, "4.19.0")
    for (const { item, imports, views, dependency } of cases) {
      const cwd = join(scratch, item)
      const options = { cwd, env, timeout: 30_000 }
      await mkdir(join(cwd, "src"), { recursive: true })
      await mkdir(join(cwd, "node_modules/@better-auth-ui"), {
        recursive: true
      })
      const sdk = join(cwd, "node_modules/@better-auth-ui/effect-ui")
      await mkdir(sdk)
      await copyFile(
        join(modules, "@better-auth-ui/effect-ui/package.json"),
        join(sdk, "package.json")
      )
      await cp(
        join(modules, "@better-auth-ui/effect-ui/dist"),
        join(sdk, "dist"),
        { recursive: true }
      )
      await symlink(
        join(modules, "@better-auth-ui/core"),
        join(cwd, "node_modules/@better-auth-ui/core"),
        "junction"
      )
      const deps: Record<string, string> = {
        effect: "4.2.0",
        "better-auth": "1.7.30"
      }
      if (item !== "two-factor-challenge")
        Object.assign(deps, { uqr: "0.1.3", "tailwind-merge": "3.4.0" })
      for (const name of Object.keys(deps)) {
        const source =
          name === "tailwind-merge"
            ? join(example, "node_modules", name)
            : join(modules, name)
        await symlink(source, join(cwd, "node_modules", name), "junction")
      }
      await json(join(cwd, "package.json"), {
        name: "two-factor-consumer",
        private: true,
        type: "module",
        packageManager: "npm@11.0.0",
        dependencies: {
          ...deps,
          "@better-auth-ui/core": "1.7.35",
          "@better-auth-ui/effect-ui": "^1.7.35"
        }
      })
      await json(join(cwd, "tsconfig.json"), {
        compilerOptions: {
          strict: true,
          module: "Preserve",
          moduleResolution: "Bundler",
          target: "ESNext",
          skipLibCheck: true,
          paths: { "@/*": ["./src/*"] }
        },
        include: ["src", "usage.ts"]
      })
      await json(join(cwd, "components.json"), {
        style: "radix-nova",
        rsc: false,
        tsx: true,
        tailwind: {
          config: "",
          css: "src/index.css",
          baseColor: "neutral",
          cssVariables: true
        },
        aliases: {
          components: "@/components",
          ui: "@/components/ui",
          utils: "@/lib/utils",
          lib: "@/lib",
          hooks: "@/hooks"
        }
      })
      await writeFile(join(cwd, "src/index.css"), '@import "tailwindcss";\n')
      await exec(
        process.execPath,
        [cli, "add", join(registry, `${item}.json`), "--yes"],
        options
      )
      const requested = (await readFile(join(cwd, "requested.txt"), "utf8"))
        .trim()
        .split("\n")
      const expectedDependencies = [
        "effect@4.2.0",
        "@better-auth-ui/core@1.7.35",
        "@better-auth-ui/effect-ui@^1.7.35"
      ]
      if (item !== "two-factor-settings")
        expectedDependencies.push("better-auth@1.7.30")
      if (item !== "two-factor-challenge")
        expectedDependencies.push("uqr@0.1.3", "tailwind-merge@3.4.0")
      assert.deepEqual(new Set(requested), new Set(expectedDependencies), item)
      const roots = await readdir(join(cwd, auth))
      assert.deepEqual(
        roots.sort(),
        [
          ...(item !== "two-factor-challenge" ? ["security-two-factor"] : []),
          ...(item !== "two-factor-settings"
            ? ["security-two-factor-challenge"]
            : []),
          ...(item === "two-factor-plugin" ? ["two-factor-plugin.ts"] : [])
        ].sort()
      )
      const registration =
        item === "two-factor-plugin"
          ? ""
          : ", twoFactorPlugin, hasTwoFactorPlugin"
      await writeFile(
        join(cwd, "usage.ts"),
        `${imports}
import { AuthSettings${registration} } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
const settings = AuthSettings.layer({ authClient: createAuthClient(), plugins: [twoFactorPlugin()] })
const enabled = await Effect.runPromise(AuthSettings.pipe(Effect.map(hasTwoFactorPlugin), Effect.provide(settings)))
if (!enabled || !${views}.every(view => typeof view === 'function')) throw new Error('Missing public API')
`
      )
      if (item === "two-factor-plugin") {
        const guide = await readFile(
          join(
            example,
            "../../apps/docs/content/docs/effectcn/plugins/two-factor.mdx"
          ),
          "utf8"
        )
        // Localization is a props reference, not another setup snippet.
        await writeFile(
          join(cwd, "src/localized-app-layers.ts"),
          `import { twoFactorPlugin } from "@/components/auth/two-factor-plugin"\nexport const plugin = twoFactorPlugin({ localization: { verify: "Confirm code" } })\n`
        )
        for (const name of [
          "auth",
          "auth-client",
          "app-layers",
          "two-factor-route",
          "password-sign-in"
        ]) {
          const body = guide
            .split(`\`\`\`ts title="${name}.ts"\n`)[1]
            ?.split("\n```")[0]
          assert.ok(body, `Missing ${name}.ts snippet`)
          await writeFile(join(cwd, "src", `${name}.ts`), body)
        }
        await writeFile(
          join(cwd, "check-route.ts"),
          `
import assert from "node:assert/strict"
import { isValidAuthPath } from "./src/two-factor-route"
for (const path of ["sign-in", "sign-up"]) assert.equal(isValidAuthPath(path), true)
assert.equal(isValidAuthPath("unknown"), false)
assert.equal(isValidAuthPath("two-factor"), process.argv[2] === "registered")
assert.equal(isValidAuthPath("verify-device"), process.argv[2] === "custom")
`
        )
        await exec(
          "bun",
          ["--no-env-file", "check-route.ts", "registered"],
          options
        )
        await exec(tsc, ["--noEmit"], options)
        const layers = join(cwd, "src/app-layers.ts")
        const settingsSource = await readFile(layers, "utf8")
        await writeFile(
          layers,
          settingsSource.replace(
            "= twoFactorPlugin()",
            '= twoFactorPlugin({ path: "verify-device" })'
          )
        )
        await exec(
          "bun",
          ["--no-env-file", "check-route.ts", "custom"],
          options
        )
        await writeFile(
          join(cwd, "src/app-layers.ts"),
          `
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { authClient } from "./auth-client"
import { twoFactorPlugin } from "@/components/auth/two-factor-plugin"
export const twoFactor = twoFactorPlugin()
export const authSettings = AuthSettings.layer({ authClient, plugins: [] })
`
        )
        await exec(
          "bun",
          ["--no-env-file", "check-route.ts", "unregistered"],
          options
        )
      }
      await exec(tsc, ["--noEmit"], options)
      await exec("bun", ["--no-env-file", "usage.ts"], options)
      const source = join(cwd, auth, `${dependency}.ts`)
      await rename(source, `${source}.withheld`)
      const missing = `./${dependency.split("/").at(-1)}`
      await assert.rejects(
        exec(tsc, ["--noEmit"], options),
        (error) =>
          error instanceof Error &&
          "stdout" in error &&
          String(error.stdout).includes(
            `TS2307: Cannot find module '${missing}'`
          )
      )
      console.log(
        `${item}: locked shadcn add, tsc --noEmit and registration passed; withholding ${missing} produced TS2307`
      )
    }
  } finally {
    await new Promise<void>((resolve) => {
      mirror.close(() => {
        resolve()
      })
    })
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
