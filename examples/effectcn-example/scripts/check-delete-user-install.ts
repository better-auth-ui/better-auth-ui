import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"

function exec(
  command: string,
  args: string[],
  options: { cwd: string; timeout?: number; env?: NodeJS.ProcessEnv }
) {
  return new Promise<void>((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error)
        reject(
          new Error(`${error.message}\n${stdout}\n${stderr}`, { cause: error })
        )
      else resolve()
    })
  })
}

async function checkVersion(directory: string, expected: string) {
  const manifest: unknown = JSON.parse(
    await readFile(join(directory, "package.json"), "utf8")
  )
  assert.ok(manifest && typeof manifest === "object" && "version" in manifest)
  assert.equal(manifest.version, expected, directory)
}
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-delete-user-install-"))
const isolated = join(scratch, "examples/effectcn-example")
const publicRoot = join(scratch, "apps/docs/public")
const canonical = "https://better-auth-ui.com"
const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

async function copyGuide(cwd: string) {
  const guide = await readFile(
    join(
      example,
      "../../apps/docs/content/docs/effectcn/plugins/delete-user.mdx"
    ),
    "utf8"
  )
  const snippets = [
    ...guide.matchAll(/^```ts title="([\w/-]+\.ts)"\n([\s\S]*?)\n```$/gmu)
  ]
  assert.deepEqual(
    snippets.map((match) => match[1]),
    [
      "lib/auth.ts",
      "app-layers.ts",
      "danger-zone-view.ts",
      "delete-account-view.ts"
    ]
  )
  await mkdir(join(cwd, "src/lib"), { recursive: true })
  await writeFile(
    join(cwd, "src/lib/auth-client.ts"),
    'import {createAuthClient} from "better-auth/client"; export const authClient=createAuthClient({baseURL:"http://127.0.0.1:9"})'
  )
  for (const [, file, source] of snippets) {
    assert.ok(file && source)
    await writeFile(join(cwd, "src", file), source)
  }
}

try {
  const cli = join(modules, "shadcn")
  await checkVersion(cli, "4.19.0")
  // Run the real hosted build with its ordinary directory layout, outside the checkout.
  await mkdir(join(isolated, "scripts"), { recursive: true })
  await symlink(modules, join(isolated, "node_modules"), "junction")
  await symlink(join(example, "src"), join(isolated, "src"), "junction")
  const builder = join(isolated, "scripts/build-registry.ts")
  await copyFile(join(example, "scripts/build-registry.ts"), builder)
  await exec(process.execPath, [builder], { cwd: isolated })

  const requests = new Set<string>()
  const mirror = createServer((req, res) => {
    const path = req.url ?? ""
    requests.add(path)
    res.setHeader("content-type", "application/json")
    if (path === "/r/colors/neutral.json") {
      res.end(
        JSON.stringify({
          inlineColors: { light: {}, dark: {} },
          cssVars: {},
          inlineColorsTemplate: "",
          cssVarsTemplate: ""
        })
      )
      return
    }
    if (
      !/^\/r\/(?:effectcn|effect-cn|effect-ui-kit)\/(?:namespace\/)?[\w-]+\.json$/u.test(
        path
      )
    ) {
      res.writeHead(404).end()
      return
    }
    void readFile(join(publicRoot, path), "utf8").then(
      (data) => {
        const item: unknown = JSON.parse(data)
        if (
          item &&
          typeof item === "object" &&
          "registryDependencies" in item
        ) {
          assert.ok(Array.isArray(item.registryDependencies))
          item.registryDependencies = item.registryDependencies.map(
            (address: unknown) => {
              assert.equal(typeof address, "string")
              return String(address).replace(`${canonical}/r/`, `${origin}/r/`)
            }
          )
        }
        res.end(JSON.stringify(item))
      },
      () => res.writeHead(404).end()
    )
  })
  mirror.listen(0, "127.0.0.1")
  await once(mirror, "listening")
  const address = mirror.address()
  assert.ok(address && typeof address !== "string")
  const origin = `http://127.0.0.1:${address.port}`
  try {
    const bin = join(scratch, "bin")
    await mkdir(bin)
    const locals = {
      effect: "4.2.0",
      "tailwind-merge": "3.4.0",
      "better-auth": "1.7.30"
    }
    // CLI writes actual item files. Only permit requests for already-linked, version-checked dependencies.
    await writeFile(
      join(bin, "npm"),
      `#!/usr/bin/env node\nconst assert = require('node:assert/strict'); const [action, separator, ...args] = process.argv.slice(2); assert.equal(action, 'install'); assert.equal(separator, '--'); const allowed = new Set(["@better-auth-ui/core@1.7.35","@better-auth-ui/effect-ui@^1.7.35",...${JSON.stringify(Object.entries(locals).map(([k, v]) => `${k}@${v}`))}]); for (const arg of args) assert.ok(allowed.has(arg), arg);\n`,
      { mode: 0o755 }
    )
    for (const scope of ["effectcn", "effect-cn", "effect-ui-kit"]) {
      for (const mode of ["direct", "namespace"]) {
        const cwd = join(scratch, `${scope}-${mode}`)
        await mkdir(join(cwd, "src"), { recursive: true })
        await mkdir(join(cwd, "node_modules/@better-auth-ui"), {
          recursive: true
        })
        for (const [name, version] of Object.entries(locals)) {
          const source = join(
            name === "tailwind-merge" ? join(example, "node_modules") : modules,
            name
          )
          await checkVersion(source, version)
          await symlink(source, join(cwd, "node_modules", name), "junction")
        }
        for (const name of ["effect-ui", "core"])
          await symlink(
            join(modules, "@better-auth-ui", name),
            join(cwd, "node_modules/@better-auth-ui", name),
            "junction"
          )
        await json(join(cwd, "package.json"), {
          name: "delete-user-consumer",
          private: true,
          type: "module",
          packageManager: "npm@11.0.0",
          dependencies: locals
        })
        await json(join(cwd, "tsconfig.json"), {
          compilerOptions: {
            module: "Preserve",
            moduleResolution: "Bundler",
            target: "ESNext",
            strict: true,
            skipLibCheck: true,
            paths: { "@/*": ["./src/*"] }
          },
          include: ["src"]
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
          },
          registries: {
            "@better-auth-ui": `${origin}/r/${scope}/namespace/{name}.json`
          }
        })
        await writeFile(join(cwd, "src/index.css"), '@import "tailwindcss";\n')
        requests.clear()
        const path = `/r/${scope}/${mode === "namespace" ? "namespace/" : ""}delete-user.json`
        const item =
          mode === "direct" ? `${origin}${path}` : "@better-auth-ui/delete-user"
        const options = {
          cwd,
          timeout: 60_000,
          env: {
            HOME: scratch,
            PATH: `${bin}${delimiter}${process.env["PATH"]}`,
            REGISTRY_URL: `${origin}/r`,
            NO_COLOR: "1"
          }
        }
        await exec(
          process.execPath,
          [join(cli, "dist/index.js"), "add", item, "--yes"],
          options
        )
        for (const name of [
          "delete-user",
          "security-settings-shared",
          "nova",
          "card",
          "button",
          "cn"
        ]) {
          const expected = path.replace(/delete-user\.json$/u, `${name}.json`)
          assert.ok(requests.has(expected), expected)
        }
        await copyGuide(cwd)
        await writeFile(
          join(cwd, "src/usage.ts"),
          `import { deleteUserPlugin, readDeleteUserOptions } from "@/components/auth/delete-user-plugin"
import { mountDangerZone } from "./danger-zone-view"
import { mountDeleteAccount } from "./delete-account-view"
import { authSettings } from "./app-layers"
import { authClient } from "./lib/auth-client"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Option } from "effect"

const read = (layer: typeof authSettings) => AuthSettings.pipe(Effect.map(readDeleteUserOptions),Effect.provide(layer),Effect.runSync)
if (!Option.isNone(read(AuthSettings.layer({authClient})))) throw new Error("Unexpected default registration")
if (Option.getOrThrow(read(authSettings)).sendDeleteAccountVerification) throw new Error("Unexpected verification")
const plugin=deleteUserPlugin({sendDeleteAccountVerification:true,localization:{deleteAccount:"Remove profile"}})
const options=Option.getOrThrow(read(AuthSettings.layer({authClient,plugins:[plugin]})))
if (!options.sendDeleteAccountVerification || options.localization.deleteAccount!=="Remove profile" || !options.localization.deleteUserVerificationSent) throw new Error("Options not applied")
if(typeof mountDeleteAccount!=="function" || typeof mountDangerZone!=="function") throw new Error("Expected mounted views")
`
        )
        await exec(join(modules, ".bin/tsc"), ["--noEmit"], options)
        await exec("bun", ["--no-env-file", "src/usage.ts"], options)
        console.log(
          `${scope} ${mode}: locked CLI install, four literal guide snippets, registration and options passed`
        )
      }
    }
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
