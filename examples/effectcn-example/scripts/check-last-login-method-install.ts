import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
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
import { delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"

const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")

const name = "last-login-method"
const scratch = await mkdtemp(join(tmpdir(), "effectcn-last-login-method-"))
const fixture = join(scratch, "workspace/examples/effectcn-example")
const registry = join(fixture, "../../apps/docs/public/r/effectcn")
const bin = join(scratch, "bin")
const locals = {
  effect: "4.2.0",
  "@better-auth/passkey": "1.7.30",
  "better-auth": "1.7.30",
  "tailwind-merge": "3.4.0",
  uqr: "0.1.3"
}
const env = {
  HOME: scratch,
  PATH: `${bin}${delimiter}${process.env["PATH"]}`,
  NO_COLOR: "1",
  BETTER_AUTH_URL: "http://127.0.0.1:9",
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
    join(
      example,
      "../../apps/docs/content/docs/effectcn/plugins/last-login-method.mdx"
    ),
    "utf8"
  )
  const snippets = [
    ...guide.matchAll(/^```ts(?: title="([\w/-]+\.ts)")?\n([\s\S]*?)\n```$/gmu)
  ]
  assert.deepEqual(
    snippets.map((match) => match[1]),
    [
      "lib/auth.ts",
      "lib/auth-client.ts",
      "app-layers.ts",
      undefined,
      undefined,
      undefined
    ]
  )
  for (const [, title, body] of snippets.slice(0, 3)) {
    assert.ok(title && body)
    const path = join(cwd, "src", title)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  }
  const [options, custom, combined] = snippets.slice(3).map((match) => match[2])
  await writeFile(
    join(cwd, "src/smoke.ts"),
    `
import {auth} from "./lib/auth"
import {authClient} from "./lib/auth-client"
import {authSettings} from "./app-layers"
import {lastLoginMethodPlugin} from "@/components/auth/last-login-method-plugin"
import {LastUsedBadge} from "@/components/auth/last-used-badge"
import {signInFromSettings} from "@/components/auth/sign-in"
import {AuthSettings,SignInEmail,SignInUsername} from "@better-auth-ui/effect-ui"
import {Effect,Layer,Schema} from "effect"
import {Html} from "effect/ui/html"
import {HtmlPlay} from "effect/ui/html/testing"
import {Locator,TestHost} from "effect/ui/testing"

if(!auth.options.plugins.some(plugin=>plugin.id==="last-login-method"))throw new Error("Server plugin missing")
const localized=AuthSettings.layer({authClient,plugins:[${options}]})
const def=Html.component({name:"CustomMethod",props:Schema.Struct({combined:Schema.Boolean}),message:Schema.Never,model:Schema.Null})
const Custom=def.make({init:()=>null,update:($)=>$.model,view:(h)=>h.div.children(h.props.combined? ${combined} : ${custom})})
const badge=Locator.attr("data-slot","last-used-badge")
const commands=Layer.mergeAll(TestHost.layer(),SignInEmail.toLayer(()=>Effect.die("submission")),SignInUsername.toLayer(()=>Effect.die("submission")))
for(const root of [authSettings,localized]){
 await Effect.gen(function*(){
  const doc={cookie:"better-auth.last_used_login_method=email"}
  Object.defineProperty(globalThis,"document",{configurable:true,value:doc})
  const play=yield* HtmlPlay.make(yield* signInFromSettings,{})
  yield* play.expect(badge).toHaveText(root===localized?"Previous":"Last")
  for(const combined of [true,false]){
   doc.cookie="better-auth.last_used_login_method="+(combined?"username":"magic-link")
   const custom=yield* HtmlPlay.make(Custom,{combined})
   yield* custom.expect(badge).toHaveText(root===localized?"Previously used":"Last used")
  }
 }).pipe(Effect.provide(root),Effect.provide(commands),Effect.scoped,Effect.runPromise)
}
`
  )
}
const isItem = Schema.is(
  Schema.Struct({
    files: Schema.Array(
      Schema.Struct({ target: Schema.String, content: Schema.String })
    ),
    registryDependencies: Schema.optionalKey(Schema.Array(Schema.String))
  })
)
async function readItem(itemName: string, namespace: boolean) {
  const item: unknown = JSON.parse(
    await readFile(
      join(registry, namespace ? "namespace" : "", `${itemName}.json`),
      "utf8"
    )
  )
  assert.ok(isItem(item))
  return item
}

async function verify(mode: "direct" | "namespace", origin: string) {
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

  for (const item of [name, "last-used-badge", "sign-in"]) {
    const { files } = await readItem(item, namespace)
    assert.ok(files.length)
    for (const file of files)
      assert.equal(
        await readFile(join(cwd, file.target.slice(2)), "utf8"),
        file.content,
        file.target
      )
  }
  await installGuide(cwd)
  await compile()
  await run(cwd, "bun", ["--no-env-file", "src/smoke.ts"])
  const wrapper = join(cwd, "src/components/auth/last-login-method-plugin.ts")
  await rename(wrapper, `${wrapper}.withheld`)
  await assert.rejects(
    compile,
    (error) =>
      error instanceof Error &&
      "stdout" in error &&
      String(error.stdout).includes(
        "TS2307: Cannot find module '@/components/auth/last-login-method-plugin'"
      )
  )
  console.log(
    `${mode}: Last Login Method installed, six guide snippets compiled, badges and withheld factory verified`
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
const assert=require("node:assert/strict");const [action,separator,...specs]=process.argv.slice(2);assert.equal(action,"install");assert.equal(separator,"--");assert.ok(specs.length);const allowed=new Set(["@better-auth-ui/core@1.7.35","@better-auth-ui/effect-ui@^1.7.35",...${JSON.stringify(Object.entries(locals).map(([pkg, version]) => `${pkg}@${version}`))}]);for(const spec of specs)assert.ok(allowed.has(spec),spec);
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
