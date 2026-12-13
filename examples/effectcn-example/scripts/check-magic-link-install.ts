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
type InstallSpec = {
  name:
    | "passkey"
    | "magic-link"
    | "multi-session"
    | "one-tap"
    | "siwe"
    | "api-key"
    | "admin"
    | "agent-auth"
    | "oauth-provider"
  guideFiles: string[]
  diagnosticFiles: string[]
  smoke: string
}

const smoke = `import { magicLinkPlugin, readMagicLinkOptions } from "@/components/auth/magic-link-plugin"
import { magicLinkFromSettings } from "@/components/auth/magic-link/magic-link"
import { magicLinkSentFromSettings } from "@/components/auth/magic-link/magic-link-sent"
import { createQrCodeSvgData } from "@better-auth-ui/core"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlScene,HtmlPlay,HtmlLocator } from "effect/ui/html/testing"
import { Locator,TestHost } from "effect/ui/testing"
import { TestClock } from "effect/testing"
const authClient=createAuthClient({baseURL:"http://127.0.0.1:9"})
for(const mode of ["default","custom","absent"] as const){
 const custom=mode==="custom"
 const plugins=mode==="absent"?[]:[magicLinkPlugin(custom?{path:"request-mail",sentPath:"check-mail",localization:{sendMagicLink:"Request Mail",magicLinkSentTo:"For: {{email}}"}}:{})]
 await Effect.scoped(Effect.gen(function*(){
  const entry=yield* magicLinkFromSettings, sent=yield* magicLinkSentFromSettings
  const options=readMagicLinkOptions(yield* AuthSettings)
  if(mode==="absent"){ if(!Option.isNone(entry)||!Option.isNone(sent)||!Option.isNone(options)) throw new Error("Absent plugin contributed a view");return }
  const paths=Option.getOrThrow(options).viewPaths.auth
  if(paths.magicLink!==(custom?"request-mail":"magic-link")||paths.magicLinkSent!==(custom?"check-mail":"magic-link-sent"))throw new Error("Incorrect paths")
  const scene=yield* HtmlScene.make(Option.getOrThrow(entry),{className:"installed-form",socialLayout:"grid",socialPosition:"top",socialProviders:[{name:"Provider",href:"/provider"}]})
  scene.expect(HtmlLocator.role("button",{name:custom?"Request Mail":"Send Magic Link"})).toExist().expect(Locator.attr("data-slot","card")).toHaveAttribute("class",/installed-form/u).expect(Locator.attr("data-slot","card")).toHaveText(/Continue with ProviderOREmail/u).expect(Locator.attr("class",/grid-cols-2/u)).toExist()
  const play=yield* HtmlPlay.make(Option.getOrThrow(sent),{email:Redacted.make("person@gmail.com")})
  yield* play.expect(HtmlLocator.role("status")).toHaveText(custom?"For: person@gmail.com":"We sent a magic link to person@gmail.com")
  const link=HtmlLocator.role("link",{name:"Open Gmail"}),url="https://mail.google.com/mail/"
  yield* play.expect(link).toHaveAttribute("href",url);yield* play.focus(link);yield* play.expect(Locator.attr("d",createQrCodeSvgData(url).path)).toExist()
 })).pipe(Effect.provide(AuthSettings.layer({authClient,plugins})),Effect.provide(TestHost.layer()),Effect.provide(TestClock.layer()),Effect.runPromise)
}
`

async function checkVersion(source: string, version: string) {
  const pkg: unknown = JSON.parse(
    await readFile(join(source, "package.json"), "utf8")
  )
  assert.ok(pkg && typeof pkg === "object" && "version" in pkg)
  assert.equal(pkg.version, version, source)
}

const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

export async function checkInstall(spec: InstallSpec) {
  const scratch = await mkdtemp(
    join(tmpdir(), `effectcn-${spec.name}-install-`)
  )
  const fixture = join(scratch, "workspace/examples/effectcn-example")
  const registry = join(fixture, "../../apps/docs/public/r/effectcn")
  const bin = join(scratch, "bin")
  const locals = {
    ...(spec.name === "oauth-provider" && {
      "@better-auth/oauth-provider": "1.7.30",
      "@better-auth-ui/core": "1.7.34"
    }),
    ...(spec.name === "agent-auth" && {
      "@better-auth/agent-auth": "0.6.2",
      "@better-auth-ui/core": "1.7.34"
    }),
    ...((spec.name === "admin" || spec.name === "multi-session") && {
      "@better-auth-ui/core": "1.7.34"
    }),
    ...(spec.name === "api-key" && {
      "@better-auth/api-key": "1.7.30",
      "@better-auth-ui/core": "1.7.34"
    }),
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

  async function installGuide(cwd: string) {
    const guidePath = join(
      example,
      `../../apps/docs/content/docs/effectcn/plugins/${spec.name}.mdx`
    )
    const guide = await readFile(guidePath, "utf8")
    const modulesFound: string[] = []
    let alternative: { path: string; body: string } | undefined
    const fences = [
      ...guide.matchAll(
        /^\s*```(?:tsx?|typescript)\b([^\n]*)\r?\n([\s\S]*?)^\s*```\s*$/gmu
      )
    ]
    assert.ok(fences.length, "Guide has no TypeScript examples")
    for (const [, meta, body] of fences) {
      const title = /\btitle="([\w/-]+\.ts)"/u.exec(meta ?? "")?.[1]
      assert.ok(
        title &&
          /^(?:[\w-]+\/)*[\w-]+\.ts$/u.test(title) &&
          (!modulesFound.includes(title) ||
            (spec.name === "one-tap" &&
              title === "lib/auth.ts" &&
              !alternative)) &&
          !title.startsWith("components/") &&
          title !== "install-smoke.ts" &&
          body,
        "Expected a distinct relative .ts file for each literal guide example"
      )
      const path = join(cwd, "src", title)
      const repeated = modulesFound.includes(title)
      modulesFound.push(title)
      if (repeated) {
        alternative = { path, body }
        continue
      }
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body)
    }
    assert.deepEqual(modulesFound, spec.guideFiles)
    assert.equal(
      fences.length,
      [...guide.matchAll(/^\s*```(?:tsx?|typescript)\b/gmu)].length,
      "Uncompiled TypeScript fence"
    )
    return alternative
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

  async function verify(
    mode: "direct" | "namespace",
    origin: string,
    name: InstallSpec["name"] | "sign-in" = spec.name
  ) {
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
    for (const packageName of name === "api-key" ||
    name === "admin" ||
    name === "multi-session" ||
    name === "agent-auth" ||
    name === "oauth-provider"
      ? ["effect-ui"]
      : ["core", "effect-ui"])
      await symlink(
        join(modules, "@better-auth-ui", packageName),
        join(cwd, "node_modules/@better-auth-ui", packageName),
        "junction"
      )
    if (name === "one-tap") {
      await mkdir(join(cwd, "node_modules/@types"))
      for (const pkg of ["@types/node", "vite"]) {
        await symlink(
          join(modules, pkg),
          join(cwd, "node_modules", pkg),
          "junction"
        )
      }
    }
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
        ...(name === "one-tap" && { types: ["node", "vite/client"] }),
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
      namespace
        ? `@better-auth-ui/${name}`
        : `${origin}/r/effectcn/${name}.json`,
      "--yes"
    ])
    const compile = () => run(cwd, join(modules, ".bin/tsc"), ["--noEmit"])
    if (name === "sign-in") {
      await compile()
      console.log(`${mode}: standalone Sign In CLI install compiled`)
      return
    }
    const item = await readItem(name, namespace)
    const views = ["sign-in", "sign-up"]
    if (name === "oauth-provider") assert.equal(item.files.length, 13)
    else if (name === "agent-auth") assert.equal(item.files.length, 7)
    else if (name === "admin") assert.equal(item.files.length, 13)
    else if (name === "passkey") assert.equal(item.files.length, 6)
    else if (name !== "api-key" && name !== "multi-session")
      assert.equal(
        item.files.length,
        name === "one-tap" || name === "siwe" ? 0 : 4
      )
    let files =
      name === "one-tap"
        ? (
            await Promise.all(views.map((view) => readItem(view, namespace)))
          ).flatMap((view) => view.files)
        : name === "siwe"
          ? (await readItem("siwe-shared", namespace)).files
          : item.files
    if (name === "multi-session") {
      const dependencies = ["account-settings", "user-button"]
      assert.deepEqual(
        item.registryDependencies,
        dependencies.map((dependency) =>
          namespace
            ? `@better-auth-ui/${dependency}`
            : `https://better-auth-ui.com/r/effectcn/${dependency}.json`
        )
      )
      assert.equal(item.files.length, 5)
      for (const module of [
        "multi-session-plugin",
        "multi-session/read",
        "multi-session/client",
        "multi-session/manage-accounts",
        "multi-session/switch-account-submenu"
      ]) {
        const target = `~/src/components/auth/${module}.ts`
        assert.ok(
          item.files.some((file) => file.target === target),
          target
        )
      }
      const payloads = await Promise.all(
        dependencies.map((dependency) => readItem(dependency, namespace))
      )
      for (const payload of payloads) assert.ok(payload.files.length > 0)
      files = [item, ...payloads].flatMap((payload) => payload.files)
    }
    assert.ok(files.length > 0)
    for (const file of files) {
      assert.ok(
        file.target.startsWith("~/src/components/auth/") ||
          (name === "multi-session" &&
            file.target.startsWith("~/src/components/user/"))
      )
      assert.equal(
        await readFile(join(cwd, file.target.slice(2)), "utf8"),
        file.content,
        file.target
      )
    }
    const alternative = await installGuide(cwd)
    if (name === "siwe") {
      for (const file of spec.guideFiles) {
        await json(join(cwd, "guide.tsconfig.json"), {
          extends: "./tsconfig.json",
          files: [`src/${file}`],
          include: []
        })
        await run(cwd, join(modules, ".bin/tsc"), [
          "--noEmit",
          "-p",
          "guide.tsconfig.json"
        ])
      }
    }
    await writeFile(join(cwd, "src/install-smoke.ts"), spec.smoke)
    await compile()
    if (alternative) {
      await writeFile(alternative.path, alternative.body)
      await compile()
    }
    await run(cwd, "bun", ["--no-env-file", "src/install-smoke.ts"])
    const withheld = name === "one-tap" ? "sign-in" : `${name}-plugin`
    const source = join(cwd, `src/components/auth/${withheld}.ts`)
    await rename(source, `${source}.withheld`)
    await assert.rejects(
      compile,
      (error) =>
        error instanceof Error &&
        "stdout" in error &&
        spec.diagnosticFiles.every((file) =>
          String(error.stdout)
            .split("\n")
            .some(
              (line) =>
                line.startsWith(`src/${file}.ts(`) &&
                line.includes(
                  `error TS2307: Cannot find module '@/components/auth/${withheld}'`
                )
            )
        )
    )
    console.log(
      `${mode}: ${name} CLI install, ${files.length} registry file byte matches, smoke and withheld-${withheld} TS2307 passed; ${spec.guideFiles.length} literal guide snippets compiled`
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
    let installServerDependency = ""
    if (spec.name === "siwe") {
      const seed = join(scratch, "server-prerequisites")
      await mkdir(seed)
      await json(join(seed, "package.json"), { private: true })
      const version = "2.38.6"
      await run(seed, "bun", [
        "--no-env-file",
        "add",
        "--exact",
        "--ignore-scripts",
        `viem@${version}`
      ])
      const source = join(seed, "node_modules/viem")
      await checkVersion(source, version)
      installServerDependency = `if(specs.includes("viem@${version}")){require("node:fs").symlinkSync(${JSON.stringify(source)},"node_modules/viem","junction");allowed.add("viem@${version}")}`
    }
    await writeFile(
      join(bin, "npm"),
      `#!/usr/bin/env node
const assert=require("node:assert/strict");const [action,separator,...specs]=process.argv.slice(2);assert.equal(action,"install");assert.equal(separator,"--");assert.ok(specs.length);const allowed=new Set(${JSON.stringify(Object.entries(locals).map(([name, version]) => `${name}@${version}`))});${installServerDependency};for(const spec of specs)assert.ok(allowed.has(spec),spec);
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
      if (spec.name === "passkey") await verify("direct", origin, "sign-in")
    } finally {
      await mirror[Symbol.asyncDispose]()
    }
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main)
  await checkInstall({
    name: "magic-link",
    smoke,
    guideFiles: [
      "lib/auth.ts",
      "lib/auth-client.ts",
      "app-layers.ts",
      "magic-link-paths.ts",
      "magic-link-view.ts",
      "magic-link-sent-view.ts",
      "magic-link-options.ts",
      "passwordless-app-layers.ts"
    ],
    diagnosticFiles: ["app-layers", "magic-link-view", "install-smoke"]
  })
