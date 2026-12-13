import { Array, Order, pipe } from "effect"
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { chromium } from "playwright"
import { build, preview } from "vite"

const scratch = process.argv[2] ?? ""
assert.ok(
  scratch,
  "run check-verify-email-otp-install.sh to prepare the scratch registries and packs"
)
const app = fileURLToPath(new URL("../", import.meta.url))
const tsc = join(app, "../../node_modules/.bin/tsc")
const standard = join(scratch, "standard-registry")
const direct = join(scratch, "direct-registry")
const entry = "verify-email-otp"
const guide = await readFile(
  new URL(
    "../../../apps/docs/content/docs/effectcn/components/auth/verify-email-otp.mdx",
    import.meta.url
  ),
  "utf8"
)
const guideMount = /^```ts\r?\n([\s\S]*?)^```[ \t]*\r?$/mu.exec(guide)?.[1]
assert.ok(guideMount, "Expected a TypeScript mount example in the guide")
const packagePacks = {
  "@better-auth-ui/core": "file:./core.tgz",
  "@better-auth-ui/effect-ui": "file:./sdk.tgz"
}

type Item = {
  registryDependencies?: string[]
  files: { path: string; type: string; target: string; content: string }[]
}

async function readItem({
  directory,
  name
}: {
  readonly directory: string
  readonly name: string
}): Promise<Item> {
  const value: unknown = JSON.parse(
    await readFile(join(directory, `${name}.json`), "utf8")
  )
  assert.ok(
    value &&
      typeof value === "object" &&
      "files" in value &&
      globalThis.Array.isArray(value.files),
    name
  )
  const files = Array.map(value.files, (file: unknown) => {
    assert.ok(
      file &&
        typeof file === "object" &&
        "path" in file &&
        typeof file.path === "string" &&
        "type" in file &&
        typeof file.type === "string" &&
        "target" in file &&
        typeof file.target === "string" &&
        "content" in file &&
        typeof file.content === "string",
      name
    )
    return {
      path: file.path,
      type: file.type,
      target: file.target,
      content: file.content
    }
  })
  const dependencies =
    "registryDependencies" in value ? value.registryDependencies : undefined
  if (dependencies === undefined) {
    return { ...value, files }
  }

  assert.ok(globalThis.Array.isArray(dependencies), name)
  const values: readonly unknown[] = dependencies
  assert.ok(
    Array.every(values, (item) => typeof item === "string"),
    name
  )
  return { ...value, files, registryDependencies: Array.fromIterable(values) }
}

function writeJson(path: string, value: unknown) {
  return writeFile(path, `${JSON.stringify(value, null, 2)}\n`)
}

async function run(
  command: string,
  {
    cwd,
    args
  }: {
    readonly cwd: string
    readonly args: readonly string[]
  }
) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" })
    child.once("error", reject)
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve()
      } else {
        reject(
          new Error(
            `${command} ${args.join(" ")}: ${globalThis.String(code ?? signal)}`
          )
        )
      }
    })
  })
}

// Serve the checked-in EffectCN primitives under their normal namespace. Use
// standard candidate metadata (including pinned npm deps), but unprojected
// sources and #ui/#lib targets, just as a direct consumer needs. No live
// EffectCN registry or example server is needed; shadcn resolves the namespace.
const primitives = new Map<string, Item>()
for (const [name, target] of [
  ["input", "src/ui/input.ts"],
  ["button", "src/ui/button.ts"],
  ["cn", "src/lib/cn.ts"]
] as const) {
  const item = await readItem({ directory: standard, name })
  assert.deepEqual(
    item.registryDependencies,
    name === "cn" ? undefined : [join(standard, "cn.json")]
  )
  const [file] = item.files
  assert.ok(file, name)
  primitives.set(name, {
    ...item,
    ...(name !== "cn" && { registryDependencies: ["@effectcn/cn"] }),
    files: [
      {
        ...file,
        target: `~/${target}`,
        content: await readFile(join(app, target), "utf8")
      }
    ]
  })
}

const requestedPrimitives = new Set<string>()

const registry = createServer((request, response) => {
  const name = request.url?.match(/^\/r\/(\w+)\.json$/u)?.[1]
  const item = name && primitives.get(name)
  if (!item || request.method !== "GET") {
    response.writeHead(404).end()
    return
  }
  requestedPrimitives.add(name)
  response
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify(item))
})
await new Promise<void>((resolve, reject) => {
  registry.once("error", reject)
  registry.listen(0, "127.0.0.1", resolve)
})

try {
  const address = registry.address()
  assert.ok(address && typeof address === "object")
  for (const mode of ["standard", "direct"] as const) {
    const root = join(scratch, mode)
    const directory = mode === "standard" ? standard : direct
    const namespace =
      mode === "direct"
        ? `http://127.0.0.1:${globalThis.String(address.port)}/r/{name}.json`
        : undefined
    await prepareConsumer(root, namespace)
    await run("bun", {
      cwd: root,
      args: ["--no-env-file", "install", "--ignore-scripts"]
    })
    requestedPrimitives.clear()
    await run("bun", {
      cwd: app,
      args: [
        "--no-env-file",
        "x",
        "--no-install",
        "shadcn",
        "add",
        join(directory, `${entry}.json`),
        "--cwd",
        root,
        "--yes"
      ]
    })
    assert.deepEqual(
      Array.sort(requestedPrimitives, Order.String),
      mode === "direct" ? ["button", "cn", "input"] : []
    )
    await run("bun", {
      cwd: root,
      args: [
        "--no-env-file",
        "install",
        "--frozen-lockfile",
        "--ignore-scripts"
      ]
    })
    await checkInstallation(root, { directory, mode })
    // Typecheck the unmodified docs fence only. Vite's entry points at the
    // separate synthetic mount below; the real-client example is never run.
    await mkdir(join(root, "typecheck"))
    await writeFile(join(root, "typecheck/verify-email-otp.ts"), guideMount)
    await run(tsc, { cwd: root, args: ["--noEmit"] })
    await writeFile(join(root, "src/main.ts"), browserEntrySource())
    await run(tsc, { cwd: root, args: ["--noEmit"] })
    await checkBrowser(root)
    console.info(
      `${mode}: candidate and full dependency closure installed byte-for-byte; literal guide and fixture typechecked; Chromium passed (0 auth requests).`
    )
  }
} finally {
  await new Promise<void>((resolve, reject) => {
    registry.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

async function prepareConsumer(root: string, namespace?: string) {
  await mkdir(join(root, "src"), { recursive: true })
  for (const pack of ["core.tgz", "sdk.tgz"]) {
    await copyFile(join(scratch, pack), join(root, pack))
  }
  await writeJson(join(root, "package.json"), {
    name: "installed-verify-email-otp",
    private: true,
    type: "module",
    ...(namespace && {
      imports: { "#ui/*": "./src/ui/*.ts", "#lib/*": "./src/lib/*.ts" }
    }),
    dependencies: {
      ...packagePacks,
      "better-auth": "1.7.30",
      tailwindcss: "4.3.2"
    },
    overrides: { "@better-auth-ui/core": packagePacks["@better-auth-ui/core"] }
  })
  await writeJson(join(root, "tsconfig.json"), {
    compilerOptions: {
      module: "ESNext",
      moduleResolution: "Bundler",
      target: "ESNext",
      strict: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      paths: { "@/*": ["./src/*"] }
    },
    include: ["src", "typecheck"]
  })
  await writeJson(join(root, "components.json"), {
    $schema: "https://ui.shadcn.com/schema.json",
    style: "radix-nova",
    rsc: false,
    tsx: true,
    tailwind: {
      config: "",
      css: "src/styles.css",
      baseColor: "neutral",
      cssVariables: true
    },
    aliases: {
      components: namespace ? "#ui" : "@/components",
      ui: namespace ? "#ui" : "@/components/ui",
      utils: namespace ? "#lib/cn" : "@/lib/utils",
      lib: namespace ? "#lib" : "@/lib",
      hooks: "@/hooks"
    },
    ...(namespace && { registries: { "@effectcn": namespace } })
  })
  await writeFile(
    join(root, "src/styles.css"),
    '@import "tailwindcss";\n@import "./styles/registry/tokens.css";\n@import "./styles/registry/nova.css";\n'
  )
  await writeFile(join(root, "src/assets.d.ts"), 'declare module "*.css" {}\n')
  await writeFile(
    join(root, "index.html"),
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Installed Verify Email OTP smoke</title><main id="app"></main><output id="verified"></output><script type="module" src="/src/main.ts"></script></html>\n'
  )
}

async function checkInstallation(
  root: string,
  {
    directory,
    mode
  }: {
    readonly directory: string
    readonly mode: "standard" | "direct"
  }
) {
  const found = new Set<string>()
  const targets = new Set(["src/styles.css", "src/assets.d.ts"])
  async function checkItem(address: string) {
    if (found.has(address)) {
      return
    }

    found.add(address)
    const namespaced = address.startsWith("@effectcn/")
    const name = namespaced
      ? address.slice("@effectcn/".length)
      : address.slice(directory.length + 1, -".json".length)
    if (!namespaced) {
      assert.equal(address, join(directory, `${name}.json`))
    }

    assert.match(name, /^[a-z-]+$/u)
    const item = namespaced
      ? primitives.get(name)
      : await readItem({ directory, name })
    assert.ok(item && Array.isReadonlyArrayNonEmpty(item.files), address)
    for (const file of item.files) {
      assert.ok(file.target.startsWith("~/src/"), file.target)
      const target = file.target.slice(2)
      assert.ok(!targets.has(target), `Duplicate install target: ${target}`)
      targets.add(target)
      assert.equal(
        await readFile(join(root, target), "utf8"),
        file.content,
        target
      )
    }
    for (const dependency of item.registryDependencies ?? []) {
      await checkItem(dependency)
    }
  }
  await checkItem(join(directory, `${entry}.json`))
  const expected = [
    ...Array.map([entry, "nova", "card"], (name) =>
      join(directory, `${name}.json`)
    ),
    ...Array.map(["input", "button", "cn"], (name) =>
      mode === "direct" ? `@effectcn/${name}` : join(directory, `${name}.json`)
    )
  ]
  assert.deepEqual(
    Array.sort(found, Order.String),
    Array.sort(expected, Order.String)
  )
  const files = await readdir(join(root, "src"), {
    recursive: true,
    withFileTypes: true
  })
  assert.deepEqual(
    pipe(
      files,
      Array.filter((file) => file.isFile()),
      Array.map((file) =>
        join(file.parentPath, file.name).slice(root.length + 1)
      ),
      Array.sort(Order.String)
    ),
    Array.sort(targets, Order.String)
  )
  for (const [name, pack, index] of [
    ["@better-auth-ui/core", "core.tgz", "dist/index.js"],
    ["@better-auth-ui/effect-ui", "sdk.tgz", "src/index.ts"]
  ] as const) {
    const installed = await realpath(join(root, "node_modules", name))
    assert.ok(
      installed.startsWith(`${root}/node_modules/`),
      `Expected a physical ${name} install in the consumer`
    )
    for (const file of ["package.json", index]) {
      const packed = execFileSync("tar", [
        "-xOf",
        join(root, pack),
        `package/${file}`
      ])
      assert.deepEqual(
        await readFile(join(installed, file)),
        packed,
        `${name}/${file} must match the checkout's tarball`
      )
    }
  }
}

async function checkBrowser(root: string) {
  await build({
    root,
    configFile: false,
    envDir: false,
    logLevel: "warn",
    plugins: [tailwindcss()]
  })
  const server = await preview({
    root,
    configFile: false,
    envDir: false,
    preview: { host: "127.0.0.1", port: 0 }
  })
  try {
    const address = server.httpServer.address()
    assert.ok(address && typeof address === "object")
    const origin = `http://127.0.0.1:${globalThis.String(address.port)}`
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const context = await browser.newContext({ serviceWorkers: "block" })
      const unexpected: string[] = []
      await context.route("**/*", (route) => {
        const request = route.request()
        const url = new URL(request.url())
        const isLocalAsset =
          url.origin === origin &&
          (url.pathname === "/" || url.pathname.startsWith("/assets/"))
        if (request.method() !== "GET" || !isLocalAsset) {
          unexpected.push(`${request.method()} ${url.origin}${url.pathname}`)
          return route.abort()
        }

        return route.continue()
      })
      const page = await context.newPage()
      const errors: string[] = []
      page.on("pageerror", (error) => {
        errors.push(error.message)
      })
      await page.goto(origin)
      await page
        .getByRole("heading", { name: "Verify your email", exact: true })
        .waitFor()
      const status = page.locator("#app").getByRole("status")
      const input = page.getByLabel("Verification code")
      assert.equal(await input.count(), 0)
      assert.equal(await page.locator("#app").getAttribute("data-sent"), null)
      await page.getByRole("button", { name: "Send Code", exact: true }).click()
      await status
        .getByText("Code request accepted.", { exact: true })
        .waitFor()
      assert.equal(await input.getAttribute("autocomplete"), "one-time-code")
      const verify = page.getByRole("button", {
        name: "Verify Code",
        exact: true
      })
      await input.fill("000000")
      await verify.click()
      await page
        .getByRole("alert")
        .getByText("Could not confirm email verification.", { exact: true })
        .waitFor()
      assert.equal(await page.locator("#verified").textContent(), "")
      await input.fill("123456")
      await verify.click()
      await status.getByText("Email verified.", { exact: true }).waitFor()
      await page
        .locator("#verified")
        .getByText("Verified", { exact: true })
        .waitFor()
      assert.equal(await page.locator("#app").getAttribute("data-sent"), "1")
      assert.equal(await page.locator("#app").getAttribute("data-checked"), "2")
      assert.deepEqual(errors, [])
      assert.deepEqual(
        unexpected,
        [],
        "no auth or other non-asset browser requests"
      )
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
}

function browserEntrySource() {
  return `import { SendVerificationOtp, VerifyEmailOtp as VerifyCommand } from "@better-auth-ui/effect-ui"
import { Effect, Layer, Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
import { VerifyEmailOtp } from "./components/auth/verify-email-otp"
import "./styles.css"

const host = document.getElementById("app")
const verified = document.getElementById("verified")
if (!host || !verified) {
  throw new Error("Missing smoke test hosts")
}
let sent = 0
let checked = 0
const fixture = Layer.merge(
  SendVerificationOtp.toLayer(() => Effect.sync(() => {
    host.dataset["sent"] = globalThis.String(++sent)
    return "acknowledged" as const
  })),
  VerifyCommand.toLayer(({ code }) => Effect.sync(() => {
    host.dataset["checked"] = globalThis.String(++checked)
    return Redacted.value(code) === "123456" ? "verified" : "unconfirmed"
  }))
)
Effect.runFork(Layer.launch(BrowserHost.mount(VerifyEmailOtp, {}, host, {
  onEmit: (event) => { verified.textContent = event._tag }
}).pipe(Layer.provide(fixture))))
`
}
