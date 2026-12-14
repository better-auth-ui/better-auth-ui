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
const smoke = `import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { authSettings, settingsTab } from "./app-layers"
import { billingAdapter as adapter } from "./lib/custom"
import { polarAdapter } from "./lib/polar"
import { autumnAdapter, creemAdapter, dodoAdapter, commetAdapter } from "./lib/providers"
import { billingFor } from "./lib/headless"
import { billingPlugin } from "@/components/auth/billing-plugin"

const calls: [string, unknown, boolean][] = []
Object.defineProperty(globalThis, "fetch", {value: async (url: string, init: RequestInit) => {
  if (init.method !== "POST" || typeof init.body !== "string") throw Error("Unexpected request")
  calls.push([url, JSON.parse(init.body), init.signal instanceof AbortSignal])
  if (url === "/api/billing/plans") return Response.json(["pro"])
  if (url === "/api/billing/state") return Response.json({usage: []})
  return Response.json({})
}})
for (const provider of [polarAdapter, autumnAdapter, creemAdapter, dodoAdapter, commetAdapter]) {
  const plans = await provider.listPlans({type:"user", userId:"a"})
  if (plans[0]?.id !== "pro") throw Error(provider.id)
}
if (!autumnAdapter.supports.seats || polarAdapter.supports.cancel) throw Error("Capabilities")
const scope = {type:"organization", organizationId:"org-a", organizationSlug:"north"} as const
const layer = authSettings(createAuthClient({baseURL:"http://127.0.0.1"}),adapter)
const tab = Option.getOrThrow(Effect.runSync(settingsTab(scope).pipe(Effect.provide(layer))))
if(tab.path!=="billing"||tab.key!=="organization:org-a:north")throw Error("Billing tab")
if (billingFor({plugins:[]}, scope) !== undefined) throw Error("Disabled scope")
const billing = billingFor({plugins:[billingPlugin({adapter,organization:true})]}, scope)
if (!billing) throw Error("Missing billing commands")
await Effect.gen(function*(){
 const scene=yield* HtmlScene.make(tab.component,{})
 const read = billing.read()
 const maybeSnapshot = yield* read.effect
 const snapshot = Option.getOrThrow(maybeSnapshot)
 if(snapshot.plans[0]?.id !== "pro" || snapshot.usage.length) throw Error("Snapshot")
 scene.resolve(read, maybeSnapshot)
 scene.expect(HtmlLocator.role("button",{name:/per year/u})).toExist()
 const input = {planId:"pro", priceId:"pro-month", seats:2}
 const subscriptionId = "sub-a"
 for (const command of [billing.checkout(input), billing.portal(), billing.cancel(subscriptionId),
   billing.restore(subscriptionId), billing.updateSeats({subscriptionId, seats:3})]) {
   if (!(yield* command.effect)) throw Error("Submit failed")
 }
 const expected = [
   ["/api/billing/plans", {scope}, true], ["/api/billing/state", {scope}, true],
   ["/api/billing/checkout", {scope,input}, false], ["/api/billing/portal", {scope}, false],
   ["/api/billing/cancel", {scope,subscriptionId}, false],
   ["/api/billing/restore", {scope,subscriptionId}, false],
   ["/api/billing/seats", {scope,subscriptionId,seats:3}, false]
 ]
 // Both reads run concurrently.
 if (calls[0]?.[0] === "/api/billing/state") calls.splice(0, 2, ...calls.slice(0, 2).reverse())
 if(JSON.stringify(calls) !== JSON.stringify(expected)) throw Error(JSON.stringify(calls))
}).pipe(Effect.scoped,Effect.runPromise)
`
const guideFiles = [
  "lib/billing.ts",
  "app-layers.ts",
  "lib/polar.ts",
  "lib/providers.ts",
  "lib/custom.ts",
  "lib/headless.ts"
]
const scratch = await mkdtemp(join(tmpdir(), "effectcn-billing-"))
const fixture = join(scratch, "workspace/examples/effectcn-example")
const registry = join(fixture, "../../apps/docs/public/r/effectcn")
const bin = join(scratch, "bin")
const locals = {
  effect: "4.2.0",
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
    join(example, "../../apps/docs/content/docs/effectcn/plugins/billing.mdx"),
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
  const name = "billing"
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
  assert.equal(files.length, 3)
  for (const file of files) {
    assert.ok(file.target.startsWith("~/src/components/auth/"))
    assert.equal(
      await readFile(join(cwd, file.target.slice(2)), "utf8"),
      file.content
    )
  }
  await installGuide(cwd)
  // Optional provider packages belong to the guide, not the registry item.
  for (const [packageName, version] of Object.entries({
    "autumn-js": "1.2.55",
    "@polar-sh/better-auth": "1.8.4",
    "@commet/better-auth": "8.1.0",
    "@creem_io/better-auth": "1.2.0",
    "@dodopayments/better-auth": "1.6.6"
  })) {
    const source = join(modules, packageName)
    const target = join(cwd, "node_modules", packageName)
    await checkVersion(source, version)
    await mkdir(dirname(target), { recursive: true })
    await symlink(source, target, "junction")
  }
  await writeFile(join(cwd, "src/install-smoke.ts"), smoke)
  await compile()
  await run(cwd, "bun", ["--no-env-file", "src/install-smoke.ts"])
  console.log(
    `${mode}: three editable files, ${guideFiles.length} compiled snippets and installed component smoke passed`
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
