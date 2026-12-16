import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import {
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

async function checkPackageVersion(source: string, expected: string) {
  const manifest: unknown = JSON.parse(
    await readFile(join(source, "package.json"), "utf8")
  )
  assert.ok(manifest && typeof manifest === "object" && "version" in manifest)
  assert.equal(manifest.version, expected, source)
}
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-phone-account-install-"))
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

const smoke = `
import { changePhoneNumberFromSettings, phoneNumberPlugin } from "./components/auth/phone-number-plugin"
import { AuthSettings, ReadAccountPhone, RemoveAccountPhone, SendAccountPhoneOtp, VerifyAccountPhone } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
for (const mode of ["default", "disabled", "absent"] as const) {
  const plugins = {
    default: [phoneNumberPlugin()],
    disabled: [phoneNumberPlugin({changePhoneNumber:false})],
    absent: []
  }[mode]
  await Effect.gen(function* () {
    const card = yield* changePhoneNumberFromSettings
    if (mode !== "default") {
      if (Option.isSome(card)) throw new Error("Unexpected account card: " + mode)
      return
    }
    const root = yield* TestHost.mount(Option.getOrThrow(card), {})
    yield* TestHost.settle
    if (!root.query(HtmlLocator.role("heading", {name:"Change phone number"}))) throw new Error("Missing installed account card")
    if (!root.query(Locator.attr("name", "phoneNumber"))) throw new Error("Missing editable phone field after account read")
    if (!root.query(HtmlLocator.role("button", {name:"Update phone number"}))) throw new Error("Missing update action")
  }).pipe(
    Effect.provide(AuthSettings.layer({authClient, plugins})),
    Effect.provide(TestHost.layer()),
    Effect.provide(ReadAccountPhone.toLayer(() => Effect.succeed({
      _tag:"Ready", ownerId:Redacted.make("fixture-owner"), phoneNumber:null
    }))),
    Effect.provide(SendAccountPhoneOtp.toLayer(() => Effect.die("Unexpected send"))),
    Effect.provide(VerifyAccountPhone.toLayer(() => Effect.die("Unexpected verification"))),
    Effect.provide(RemoveAccountPhone.toLayer(() => Effect.die("Unexpected removal"))),
    Effect.scoped, Effect.runPromise
  )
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
    name: "phone-account-consumer",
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
    await add("@better-auth-ui/phone-number")
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
  await writeFile(join(cwd, "src/usage.ts"), smoke)
  await compile()
  await run("bun", ["--no-env-file", "src/usage.ts"])
  console.log(
    "Phone account: locked CLI install compiled; default card mounted and read account; disabled and unregistered cards absent"
  )
} finally {
  await rm(scratch, { recursive: true, force: true })
}
