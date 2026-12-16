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
import { delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"

const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const smoke = `import { captchaSignInFromSettings, captchaPlugin } from "@/components/auth/captcha-plugin"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"

import { captchafoxWidget } from "./captchafox-widget"
import { turnstileWidget } from "./turnstile-widget"
import { hcaptchaWidget } from "./hcaptcha-widget"
import assert from "node:assert/strict"
for (const widget of [captchafoxWidget, turnstileWidget, hcaptchaWidget]) {
 const calls: string[] = []
 const state: {reset?: (()=>void) | null} = {}
 const api = {
   render(_element: HTMLElement, options: Record<string, unknown>) {
     const keys = widget === captchafoxWidget ? ["onVerify", "onExpire", "onFail", "onError"] : ["callback", "expired-callback", "error-callback"]
     for (const key of keys) {
       const notify = options[key]
       if(typeof notify !== "function") throw Error("Missing callback: " + key)
       notify("synthetic")
     }
     return "widget"
   },
   reset(id: string) { calls.push("reset:" + id) },
   remove(id: string) { calls.push("remove:" + id) }
 }
 const dispose = widget(api,"public").render({
   element: {} as HTMLDivElement,
   setToken: value=>calls.push(value === "synthetic" ? "ok" : "bad"),
   clearToken: ()=>calls.push("clear"),
   setReset: handler=>{ state.reset=handler }
 })
 if(!state.reset) throw Error("Missing widget reset")
 state.reset()
 dispose()
 assert.deepEqual(calls,["ok","clear","clear",...(widget===captchafoxWidget?["clear"]:[]),"reset:widget","remove:widget"])
}
const authClient=createAuthClient({ baseURL:"http://127.0.0.1:9" })
const plugin=captchaPlugin({render:()=>()=>{}})
for(const plugins of [[],[plugin]]){
 await Effect.gen(function*(){
  const binding=yield* captchaSignInFromSettings
  const scene=yield* HtmlScene.make(binding.SignIn,{})
  if(binding.widget) scene.expectMount(binding.widget())
  if(scene.all(Locator.attr("data-slot","captcha")).length!==plugins.length) throw Error("Unexpected widget count")
 }).pipe(Effect.provide(AuthSettings.layer({authClient,plugins})),Effect.scoped,Effect.runPromise)
}
`
const guideFiles = [
  "lib/auth.ts",
  "lib/extended-captcha.ts",
  "app-layers.ts",
  "sign-in-page.ts",
  "turnstile-widget.ts",
  "turnstile-page.ts",
  "hcaptcha-widget.ts",
  "hcaptcha-page.ts",
  "captchafox-widget.ts",
  "captchafox-page.ts"
]
const scratch = await mkdtemp(join(tmpdir(), "effectcn-captcha-"))
const fixture = join(scratch, "workspace/examples/effectcn-example")
const registry = join(fixture, "../../apps/docs/public/r/effectcn")
const bin = join(scratch, "bin")
const locals = {
  effect: "4.2.0",
  "@better-auth/passkey": "1.7.30",
  uqr: "0.1.3",
  "better-auth": "1.7.30",
  "tailwind-merge": "3.4.0"
}
const env = {
  HOME: scratch,
  PATH: `${bin}${delimiter}${process.env["PATH"]}`,
  NO_COLOR: "1",
  REGISTRY_URL: ""
}
const run = (cwd: string, program: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    execFile(
      program,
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

async function checkVersion(source: string, version: string) {
  const pkg: unknown = JSON.parse(
    await readFile(join(source, "package.json"), "utf8")
  )
  assert.ok(pkg && typeof pkg === "object" && "version" in pkg)
  assert.equal(pkg.version, version, source)
}
const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

async function installGuide(cwd: string) {
  const guide = await readFile(
    join(example, "../../apps/docs/content/docs/effectcn/plugins/captcha.mdx"),
    "utf8"
  )
  const fences = [
    ...guide.matchAll(/^```ts title="([\w/-]+\.ts)"\n([\s\S]*?)\n```$/gmu)
  ]
  assert.deepEqual(
    fences.map((match) => match[1]),
    guideFiles
  )
  assert.equal(
    fences.length,
    [...guide.matchAll(/^```(?:tsx?|typescript)\b/gmu)].length
  )
  for (const [, title, body] of fences) {
    assert.ok(title && body)
    const path = join(cwd, "src", title)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  }
}
const isItem = Schema.is(
  Schema.Struct({
    files: Schema.Array(
      Schema.Struct({ target: Schema.String, content: Schema.String })
    ),
    registryDependencies: Schema.optionalKey(Schema.Array(Schema.String))
  })
)
async function readItem(name: string, namespace: boolean) {
  const item: unknown = JSON.parse(
    await readFile(
      join(registry, namespace ? "namespace" : "", `${name}.json`),
      "utf8"
    )
  )
  assert.ok(isItem(item))
  return item
}

async function verify(mode: "direct" | "namespace", origin: string) {
  const name = "captcha"
  const cwd = join(scratch, name, mode),
    namespace = mode === "namespace"
  await mkdir(join(cwd, "src"), { recursive: true })
  await mkdir(join(cwd, "node_modules/@better-auth-ui"), { recursive: true })
  for (const [packageName, version] of Object.entries(locals)) {
    const source = join(
      packageName === "tailwind-merge"
        ? join(example, "node_modules")
        : modules,
      packageName
    )
    await checkVersion(source, version)
    await mkdir(dirname(join(cwd, "node_modules", packageName)), {
      recursive: true
    })
    await symlink(source, join(cwd, "node_modules", packageName), "junction")
  }
  for (const packageName of ["core", "effect-ui"])
    await symlink(
      join(modules, "@better-auth-ui", packageName),
      join(cwd, "node_modules/@better-auth-ui", packageName),
      "junction"
    )
  await json(join(cwd, "package.json"), {
    name: `consumer-${mode}`,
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
      "@better-auth-ui": `${origin}/r/effectcn/namespace/{name}.json`
    }
  })
  await writeFile(join(cwd, "src/index.css"), '@import "tailwindcss";\n')
  await run(cwd, process.execPath, [
    join(modules, "shadcn/dist/index.js"),
    "add",
    namespace ? `@better-auth-ui/${name}` : `${origin}/r/effectcn/${name}.json`,
    "--yes"
  ])
  const compile = () => run(cwd, join(modules, ".bin/tsc"), ["--noEmit"])
  const { files } = await readItem(name, namespace)
  assert.equal(files.length, 1)
  for (const file of files) {
    assert.ok(file.target.startsWith("~/src/components/auth/"))
    assert.equal(
      await readFile(join(cwd, file.target.slice(2)), "utf8"),
      file.content
    )
  }
  await installGuide(cwd)
  await writeFile(join(cwd, "src/install-smoke.ts"), smoke)
  await compile()
  await run(cwd, "bun", ["--no-env-file", "src/install-smoke.ts"])
  console.log(
    `${mode}: editable plugin, ${guideFiles.length} compiled snippets and installed component smoke passed`
  )
}
try {
  await mkdir(join(fixture, "scripts"), { recursive: true })
  await copyFile(
    join(example, "scripts/build-registry.ts"),
    join(fixture, "scripts/build-registry.ts")
  )
  await symlink(join(example, "src"), join(fixture, "src"), "junction")
  await symlink(modules, join(fixture, "node_modules"), "junction")
  await mkdir(bin)
  await run(fixture, process.execPath, ["scripts/build-registry.ts"])
  await checkVersion(join(modules, "shadcn"), "4.19.0")
  await writeFile(
    join(bin, "npm"),
    `#!/usr/bin/env node
const assert=require("node:assert/strict");const [action,separator,...specs]=process.argv.slice(2);assert.equal(action,"install");assert.equal(separator,"--");assert.ok(specs.length);const allowed=new Set(["@better-auth-ui/core@1.7.35","@better-auth-ui/effect-ui@^1.7.35",...${JSON.stringify(Object.entries(locals).map(([name, version]) => `${name}@${version}`))}]);for(const spec of specs)assert.ok(allowed.has(spec),spec);
`,
    { mode: 0o755 }
  )
  const mirror = createServer((req, res) => {
    const url = req.url ?? ""
    if (url === "/r/colors/neutral.json") {
      res.setHeader("content-type", "application/json")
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
    const match = /^\/r\/effectcn\/(namespace\/)?([\w-]+)\.json$/u.exec(url)
    if (!match?.[2]) {
      res.writeHead(404).end()
      return
    }
    void readItem(match[2], !!match[1]).then(
      (item) => {
        const registryDependencies = item.registryDependencies?.map((dep) =>
          dep.replace("https://better-auth-ui.com/r/", `${env.REGISTRY_URL}/`)
        )
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify({ ...item, registryDependencies }))
      },
      () => {
        res.writeHead(404).end()
      }
    )
  })
  mirror.listen(0, "127.0.0.1")
  await once(mirror, "listening")
  try {
    const address = mirror.address()
    assert.ok(address && typeof address !== "string")
    const origin = `http://127.0.0.1:${address.port}`
    env.REGISTRY_URL = `${origin}/r`
    await verify("direct", origin)
    await verify("namespace", origin)
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
