import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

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
const scratch = await mkdtemp(join(tmpdir(), "effectcn-theme-install-"))
const isolated = join(scratch, "examples/effectcn-example")
const publicRoot = join(scratch, "apps/docs/public")
const canonical = "https://better-auth-ui.com"
const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

// The guide intentionally presents two alternatives with the same filename. Compile
// them in separate directories without modifying the snippets or their imports.
async function checkGuide(options: {
  cwd: string
  timeout: number
  env: NodeJS.ProcessEnv
}) {
  const { cwd } = options
  const guide = await readFile(
    join(example, "../../apps/docs/content/docs/effectcn/plugins/theme.mdx"),
    "utf8"
  )
  const snippets = [
    ...guide.matchAll(/^```ts(?: title="([\w-]+\.ts)")?\n([\s\S]*?)\n```$/gmu)
  ]
  assert.equal(
    snippets.length,
    [...guide.matchAll(/^\s*```(?:ts|tsx|typescript)\b/gmu)].length,
    "Uncompiled TypeScript fence"
  )
  assert.deepEqual(
    snippets.map((match) => match[1]),
    ["app-layers.ts", "app-layers.ts", undefined]
  )
  for (const [index, directory] of ["live", "static", "standalone"].entries()) {
    const snippet = snippets[index]
    assert.ok(snippet?.[2])
    const target = join(cwd, "src", directory)
    await mkdir(target)
    await writeFile(join(target, snippet[1] ?? "usage.ts"), snippet[2])
  }
  await mkdir(join(cwd, "src/lib"), { recursive: true })
  await writeFile(
    join(cwd, "src/lib/auth-client.ts"),
    'import { createAuthClient } from "better-auth/client"\nexport const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })\n'
  )
  const compile = () => exec(join(modules, ".bin/tsc"), ["--noEmit"], options)
  const wrapper = join(cwd, "src/components/auth/theme-plugin.ts")
  await rename(wrapper, `${wrapper}.withheld`)
  try {
    await assert.rejects(compile, (error: unknown) => {
      assert.ok(error instanceof Error)
      for (const variant of ["live", "static"])
        assert.match(
          error.message,
          new RegExp(
            `src/${variant}/app-layers\\.ts\\(\\d+,\\d+\\): error TS2307: Cannot find module '@/components/auth/theme-plugin'`,
            "u"
          )
        )
      return true
    })
  } finally {
    await rename(`${wrapper}.withheld`, wrapper)
  }
  await writeFile(
    join(cwd, "src/guide.ts"),
    `import { authSettings as live } from "./live/app-layers"
import { authSettings as snapshot } from "./static/app-layers"
import { mountAppearance } from "./standalone/usage"
import { AuthSettings, type ThemeMode } from "@better-auth-ui/effect-ui"
import { readThemeOptions } from "@/components/auth/theme-plugin"
import { Effect, Option } from "effect"

let preference: ThemeMode = "system"
const setTheme = (next: ThemeMode) => { preference = next; document.body.dataset.theme = next }
const readSnapshot = () => AuthSettings.pipe(Effect.map(s => Option.getOrThrow(readThemeOptions(s))), Effect.provide(snapshot(preference, setTheme)), Effect.runSync)
const first = readSnapshot()
first.setTheme("dark")
if (first.props().theme !== "system" || readSnapshot().props().theme !== "dark") throw new Error("Snapshot was not replaced correctly")
const host = document.querySelector("main")!
Effect.runFork(Effect.gen(function* () {
  const mounted = yield* mountAppearance(host)
  document.querySelector("button")!.onclick = () => { setTheme("system"); mounted.refresh() }
  yield* Effect.never
}).pipe(Effect.provide(live(() => preference, setTheme)), Effect.scoped))
`
  )
  await compile()
  await exec(
    "bun",
    ["--no-env-file", "build", "src/guide.ts", "--outfile", "guide.js"],
    options
  )
  const executablePath =
    process.env["CHROMIUM_PATH"] ??
    [chromium.executablePath(), "/usr/bin/chromium"].find((path) =>
      existsSync(path)
    )
  const browser = await chromium.launch({
    ...(executablePath && { executablePath }),
    args: ["--disable-background-networking"]
  })
  try {
    const page = await browser.newPage()
    const url = "http://127.0.0.1:9876/"
    await page.route("**/*", (route) => {
      if (route.request().url() === url)
        return route.fulfill({
          contentType: "text/html",
          body: '<main></main><button>External preference</button><script type="module" src="/guide.js"></script>'
        })
      if (route.request().url() === `${url}guide.js`)
        return route.fulfill({
          contentType: "text/javascript",
          path: join(cwd, "guide.js")
        })
      return route.abort()
    })
    await page.goto(url)
    const radio = (name: string) =>
      page.getByRole("radio", { name, exact: true })
    await radio("Dark").waitFor()
    assert.ok(await radio("Dark").isChecked())
    await radio("Light").check()
    await page.locator('body[data-theme="light"]').waitFor()
    await page.getByRole("button", { name: "External preference" }).click()
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLInputElement>('input[value="system"]')
          ?.checked
    )
    assert.ok(await radio("System").isChecked())
  } finally {
    await browser.close()
  }
  console.log(
    "Theme guide: three literal snippets, missing-wrapper TS2307, snapshot replacement, standalone selection and live refresh passed"
  )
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
          name: "theme-consumer",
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
        const path = `/r/${scope}/${mode === "namespace" ? "namespace/" : ""}theme.json`
        const item =
          mode === "direct" ? `${origin}${path}` : "@better-auth-ui/theme"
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
        for (const name of ["theme", "account-settings", "user-button", "cn"]) {
          const expected = path.replace(/theme\.json$/u, `${name}.json`)
          assert.ok(requests.has(expected), expected)
        }
        await writeFile(
          join(cwd, "src/usage.ts"),
          `import { themePlugin, readThemeOptions } from "./components/auth/theme-plugin"
import { Appearance } from "./components/auth/theme/appearance"
import { AuthSettings, type ThemeMode } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
let preference: ThemeMode = "dark"
const plugin = themePlugin({ getTheme: () => preference, setTheme: next => { preference = next }, themes: ["light", "dark"], localization: { dark: "Oscuro" } })
export const mount = (host: HTMLElement) => Appearance(host, { className: "theme-card" }).pipe(Effect.provide(AuthSettings.layer({ authClient, plugins: [plugin] })))
const read = (plugins: typeof plugin[]) => AuthSettings.pipe(Effect.map(readThemeOptions), Effect.provide(AuthSettings.layer({ authClient, plugins })), Effect.runSync)
if (!Option.isNone(read([]))) throw new Error("Unexpected Theme without registration")
const binding = Option.getOrThrow(read([plugin]))
const props = binding.props()
if (props.theme !== "dark" || props.themePresentation.localization.dark !== "Oscuro" || props.themePresentation.themes.join() !== "light,dark") throw new Error("Theme options not applied")
binding.setTheme("light")
if (binding.props().theme !== "light") throw new Error("Preference not synchronized")
`
        )
        await exec(join(modules, ".bin/tsc"), ["--noEmit"], options)
        await exec("bun", ["--no-env-file", "src/usage.ts"], options)
        if (scope === "effectcn" && mode === "direct") await checkGuide(options)
        console.log(
          `${scope} ${mode}: locked shadcn add, compile and execute installed Theme`
        )
      }
    }
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
