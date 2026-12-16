import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import {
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
import { delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

async function checkPackageVersion(source: string, expected: string) {
  const manifest: unknown = JSON.parse(
    await readFile(join(source, "package.json"), "utf8")
  )
  assert.ok(manifest && typeof manifest === "object" && "version" in manifest)
  assert.equal(manifest.version, expected, source)
}
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-anonymous-install-"))
const cwd = join(scratch, "consumer")
const registry = join(scratch, "registry")
const bin = join(scratch, "bin")
const json = (path: string, data: unknown) =>
  writeFile(path, JSON.stringify(data))
const locals = {
  effect: "4.2.0",
  "better-auth": "1.7.30",
  "tailwind-merge": "3.4.0"
}

// Compile the guide's files without rewriting imports, examples or highlight comments.
async function installGuide() {
  const guide = await readFile(
    join(
      example,
      "../../apps/docs/content/docs/effectcn/plugins/anonymous.mdx"
    ),
    "utf8"
  )
  const snippets = [
    ...guide.matchAll(/^```ts(?: title="([\w/-]+\.ts)")?\n([\s\S]*?)\n```$/gmu)
  ]
  assert.deepEqual(
    snippets.map((match) => match[1]),
    ["lib/auth.ts", "lib/auth-client.ts", "app-layers.ts", undefined]
  )
  assert.equal(
    snippets.length,
    [...guide.matchAll(/^```(?:ts|tsx|typescript)\b/gmu)].length,
    "Uncompiled TypeScript fence"
  )
  for (const [, title, body] of snippets) {
    assert.ok(body)
    const path = join(cwd, "src", title ?? "options.ts")
    await mkdir(dirname(path), { recursive: true })
    await writeFile(
      path,
      title
        ? body
        : `import { anonymousPlugin } from "@/components/auth/anonymous-plugin"\nexport const options = ${body}\n`
    )
  }
}

const smoke = `
import { auth } from "./lib/auth"
import { authClient } from "./lib/auth-client"
import { authSettings } from "./app-layers"
import { options } from "./options"
import { signInFromSettings } from "@/components/auth/sign-in"
import { signUpWithEmailFromSettings } from "@/components/auth/sign-up"
import { ObservePasswordStrength } from "@/components/auth/password-strength-meter"
import { AuthSettings, localization, SignInAnonymous } from "@better-auth-ui/effect-ui"
import { Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"

function check(condition: boolean, message: string) { if (!condition) throw new Error(message) }
check(auth.options.plugins.some(plugin => plugin.id === "anonymous"), "Missing guide server plugin")
check(typeof authClient.signIn.anonymous === "function", "Missing guide client method")
const command = await Effect.serviceOption(SignInAnonymous).pipe(Effect.provide(authSettings), Effect.runPromise)
check(Option.isSome(command), "Guide root did not provide SignInAnonymous")
const custom = AuthSettings.layer({ authClient, plugins: [options] })
const absent = AuthSettings.layer({ authClient })
const defaultLabel = "Continue as guest"
const customLabel = "Explore as a guest"
for (const [root, expected] of [[authSettings, defaultLabel], [custom, customLabel], [absent, undefined]] as const) {
  await Effect.gen(function* () {
    const signIn = yield* signInFromSettings
    const signUp = yield* signUpWithEmailFromSettings
    const signInScene = yield* HtmlScene.make(signIn, {})
    const signUpScene = yield* HtmlScene.make(signUp.component, {})
    signUpScene.expectMount(
      Locator.attr("data-slot", "password-strength-meter"),
      ObservePasswordStrength({ copy: localization.auth, minLength: 8 })
    ).expectExact()
    for (const scene of [signInScene, signUpScene]) {
      for (const name of [defaultLabel, customLabel]) {
        const button = HtmlLocator.role("button", { name })
        check(scene.all(button).length === (name === expected ? 1 : 0), "Unexpected button count: " + name + " (expected label: " + expected + ")")
        if (name === expected) scene.expect(button).toHaveAttribute("type", "button")
      }
    }
  }).pipe(Effect.provide(root), Effect.scoped, Effect.runPromise)
}
`

try {
  await mkdir(join(cwd, "src"), { recursive: true })
  await mkdir(join(cwd, "node_modules/@better-auth-ui"), { recursive: true })
  await mkdir(bin)
  const env = {
    PATH: `${bin}${delimiter}${process.env["PATH"]}`,
    HOME: scratch,
    NO_COLOR: "1",
    BETTER_AUTH_URL: "http://127.0.0.1:9"
  }
  const run = (command: string, args: string[]) =>
    new Promise<void>((resolve, reject) => {
      execFile(
        command,
        args,
        { cwd, env, timeout: 60_000, encoding: "utf8" },
        (error, stdout, stderr) => {
          if (error) {
            const failure = new Error(error.message, { cause: error })
            Object.assign(failure, { stdout, stderr })
            reject(failure)
          } else resolve()
        }
      )
    })
  const compile = () => run(join(modules, ".bin/tsc"), ["--noEmit"])
  await run(process.execPath, [
    join(example, "scripts/build-registry.ts"),
    "--local",
    registry
  ])
  await checkPackageVersion(join(modules, "shadcn"), "4.19.0")
  for (const [name, version] of Object.entries(locals)) {
    const source = join(
      name === "tailwind-merge" ? join(example, "node_modules") : modules,
      name
    )
    await checkPackageVersion(source, version)
    await symlink(source, join(cwd, "node_modules", name), "junction")
  }
  for (const name of ["core", "effect-ui"])
    await symlink(
      join(modules, "@better-auth-ui", name),
      join(cwd, "node_modules/@better-auth-ui", name),
      "junction"
    )
  // shadcn writes the item files itself. Its package-manager step may request only prelinked, locked packages.
  await writeFile(
    join(bin, "npm"),
    `#!/usr/bin/env node
const assert = require('node:assert/strict');
const [action, separator, ...args] = process.argv.slice(2); assert.equal(action,'install'); assert.equal(separator,'--'); assert.ok(args.length);
const allowed = new Set(["@better-auth-ui/core@1.7.35","@better-auth-ui/effect-ui@^1.7.35",...${JSON.stringify(Object.entries(locals).map(([key, value]) => `${key}@${value}`))}]);
for(const spec of args) assert.ok(allowed.has(spec),spec);
`,
    { mode: 0o755 }
  )
  await json(join(cwd, "package.json"), {
    name: "anonymous-consumer",
    private: true,
    type: "module",
    packageManager: "npm@11.0.0",
    dependencies: locals
  })
  await json(join(cwd, "tsconfig.json"), {
    compilerOptions: {
      strict: true,
      exactOptionalPropertyTypes: true,
      module: "Preserve",
      moduleResolution: "Bundler",
      target: "ESNext",
      skipLibCheck: true,
      paths: { "@/*": ["./src/*"] }
    },
    include: ["src"]
  })
  const mirror = createServer((req, res) => {
    if (req.url === "/r/colors/neutral.json") {
      res.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          inlineColors: { light: {}, dark: {} },
          cssVars: {},
          inlineColorsTemplate: "",
          cssVarsTemplate: ""
        })
      )
      return
    }
    const name = /^\/r\/([\w-]+\.json)$/u.exec(req.url ?? "")?.[1]
    if (!name) {
      res.writeHead(404).end()
      return
    }
    void readFile(join(registry, name)).then(
      (body) =>
        res.writeHead(200, { "content-type": "application/json" }).end(body),
      () => res.writeHead(404).end()
    )
  })
  mirror.listen(0, "127.0.0.1")
  await once(mirror, "listening")
  try {
    const address = mirror.address()
    assert.ok(address && typeof address !== "string")
    const url = `http://127.0.0.1:${address.port}/r`
    Object.assign(env, { REGISTRY_URL: url })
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
      registries: { "@better-auth-ui": `${url}/{name}.json` }
    })
    await writeFile(join(cwd, "src/index.css"), '@import "tailwindcss";\n')
    const add = (...items: string[]) =>
      run(process.execPath, [
        join(modules, "shadcn/dist/index.js"),
        "add",
        ...items,
        "--yes"
      ])
    await add("@better-auth-ui/anonymous")
    await installGuide()
    await compile()
    const wrapper = join(cwd, "src/components/auth/anonymous-plugin.ts")
    await rename(wrapper, `${wrapper}.withheld`)
    await assert.rejects(
      compile,
      (error) =>
        error instanceof Error &&
        "stdout" in error &&
        /app-layers\.ts\(\d+,\d+\): error TS2307: Cannot find module '@\/components\/auth\/anonymous-plugin'/u.test(
          String(error.stdout)
        )
    )
    await rename(`${wrapper}.withheld`, wrapper)
    await add("@better-auth-ui/sign-in", "@better-auth-ui/sign-up")
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
  await writeFile(join(cwd, "src/usage.ts"), smoke)
  await compile()
  await run("bun", ["--no-env-file", "src/usage.ts"])
  console.log(
    "Anonymous: locked CLI add, four guide snippets, guide root SignInAnonymous service, missing-wrapper TS2307, default/custom/absent actions on both installed forms passed"
  )
} finally {
  await rm(scratch, { recursive: true, force: true })
}
