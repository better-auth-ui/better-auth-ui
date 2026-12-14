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
import { delimiter, dirname, join } from "node:path"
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
const scratch = await mkdtemp(join(tmpdir(), "effectcn-email-otp-install-"))
const isolated = join(scratch, "examples/effectcn-example")
const publicRoot = join(scratch, "apps/docs/public")
const canonical = "https://better-auth-ui.com"
const json = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value))

async function checkOwnerForm(options: Parameters<typeof exec>[2]) {
  const { cwd } = options
  await exec(
    "bun",
    ["--no-env-file", "build", "src/owner.ts", "--outfile", "owner.js"],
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
          body: '<main></main><script type="module" src="/owner.js"></script>'
        })
      if (route.request().url() === `${url}owner.js`)
        return route.fulfill({
          contentType: "text/javascript",
          path: join(cwd, "owner.js")
        })
      return route.abort()
    })
    await page.goto(url)
    await page.getByRole("button", { name: "Enviar código" }).click()
    const code = page.getByRole("textbox", { name: "Código de cuenta" })
    assert.equal(await code.getAttribute("pattern"), "[0-9]{4}")
    await code.fill("1234")
    await page.getByRole("button", { name: "Confirmar código" }).click()
    await page.getByText("Cuenta verificada", { exact: true }).waitFor()
  } finally {
    await browser.close()
  }
}

async function installGuideSamples(cwd: string) {
  const guide = await readFile(
    join(
      example,
      "../../apps/docs/content/docs/effectcn/plugins/email-otp.mdx"
    ),
    "utf8"
  )
  const fences = [
    ...guide.matchAll(/^```(ts|tsx|typescript)\b([^\n]*)\n([\s\S]*?\n)```$/gmu)
  ]
  assert.equal(
    fences.length,
    [...guide.matchAll(/^\s*```(?:ts|tsx|typescript)\b/gmu)].length
  )
  const paths = new Set<string>()
  for (const [index, [, language, header, body]] of fences.entries()) {
    assert.ok(body && header !== undefined)
    const title = /\btitle="([^"]+)"/u.exec(header)?.[1]
    const path =
      title ?? `sample-${index + 1}.${language === "tsx" ? "tsx" : "ts"}`
    assert.match(path, /^(?:[\w-]+\/)*[\w-]+\.tsx?$/u)
    assert.ok(!paths.has(path), `Duplicate guide filename: ${path}`)
    paths.add(path)
    const file = join(cwd, "src", path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, body, { flag: "wx" })
  }
  for (const path of [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "auth-route.ts"
  ])
    assert.ok(paths.has(path), `Missing guide sample: ${path}`)
  return paths.size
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
    if (!/^\/r\/effectcn\/(?:namespace\/)?[\w-]+\.json$/u.test(path)) {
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
    const scope = "effectcn"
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
        name: "email-otp-consumer",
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
      const path = `/r/${scope}/${mode === "namespace" ? "namespace/" : ""}email-otp.json`
      const item =
        mode === "direct" ? `${origin}${path}` : "@better-auth-ui/email-otp"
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
        "email-otp",
        "account-settings",
        "password-strength-meter",
        "verify-email-otp",
        "sign-up",
        "cn"
      ]) {
        const expected = path.replace(/email-otp\.json$/u, `${name}.json`)
        assert.ok(requests.has(expected), expected)
      }
      for (const requested of requests) {
        if (requested === "/r/colors/neutral.json") continue
        const manifest: unknown = JSON.parse(
          await readFile(join(publicRoot, requested), "utf8")
        )
        assert.ok(
          manifest && typeof manifest === "object" && "files" in manifest
        )
        assert.ok(Array.isArray(manifest.files))
        for (const file of manifest.files as unknown[]) {
          assert.ok(
            file &&
              typeof file === "object" &&
              "target" in file &&
              "content" in file
          )
          const { target, content } = file
          assert.ok(typeof target === "string" && typeof content === "string")
          assert.match(target, /^~\/src\/[\w/-]+\.(?:ts|css)$/u)
          assert.deepEqual(
            await readFile(join(cwd, target.slice(2))),
            Buffer.from(content),
            target
          )
        }
      }
      const sampleCount = await installGuideSamples(cwd)
      await writeFile(
        join(cwd, "src/owner.ts"),
        `import { accountVerifyEmailOtpFromSettings } from "@/components/auth/verify-email-otp"
import { emailOtpPlugin } from "@/components/auth/email-otp-plugin"
import { authClient } from "@/lib/auth-client"
import { AuthSettings, SendVerificationOtp, VerifyEmailOtp } from "@better-auth-ui/effect-ui"
import { Effect, Layer, Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
const settings = AuthSettings.layer({ authClient, plugins: [emailOtpPlugin({
  emailVerification: true, otpLength: 4,
  localization: { sendCode: "Enviar código", code: "Código de cuenta", verifyCode: "Confirmar código", emailVerified: "Cuenta verificada" }
})] })
const commands = Layer.merge(
  SendVerificationOtp.toLayer(() => Effect.succeed("acknowledged")),
  VerifyEmailOtp.toLayer(({ code }) => Effect.succeed(Redacted.value(code) === "1234" ? "verified" : "unconfirmed"))
)
Effect.runFork(Effect.gen(function* () {
  const form = yield* accountVerifyEmailOtpFromSettings
  yield* BrowserHost.mountEffect(form, {}, document.querySelector("main")!)
  yield* Effect.never
}).pipe(Effect.provide(settings), Effect.provide(commands), Effect.scoped))
`
      )
      await writeFile(
        join(cwd, "src/usage.ts"),
        `import { emailOtpPlugin, readEmailOtpOptions } from "@/components/auth/email-otp-plugin"
import { emailOtpFromSettings } from "@/components/auth/email-otp/email-otp"
import { signupEmailOtpOffer } from "@/components/auth/email-otp/signup-otp-offer"
import { changeEmailOtpFromSettings } from "@/components/auth/email-otp/change-email-otp"
import { forgotPasswordOtpFromSettings } from "@/components/auth/email-otp/forgot-password-otp"
import { resetPasswordOtpFromSettings } from "@/components/auth/email-otp/reset-password-otp"
import { verifyEmailOtpFromSettings } from "@/components/auth/email-otp/verify-email-otp"
import { makeAccountSettings } from "@/components/auth/settings/account-settings"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Option } from "effect"
import { HtmlServer } from "effect/ui/html"
import { authClient } from "@/lib/auth-client"
import { authSettings } from "@/app-layers"
import { isEmailOtpPath } from "@/auth-route"
import { setPasswordOtpFromSettings } from "@/components/auth/email-otp/set-password-otp"
const plugin = emailOtpPlugin({ changeEmail: true, verifyCurrentEmail: true, emailVerification: true, passwordReset: true, path: "code", otpLength: 4 })
const settings = AuthSettings.layer({
  authClient,
  plugins: [plugin]
})
for (const extra of [false, true]) {
  const signupSettings = AuthSettings.layer({
    authClient, plugins: [plugin],
    additionalFields: extra ? [{ name: "department", label: "Department", type: "string", required: true, signUp: true }] : []
  })
  await Effect.runPromise(Effect.gen(function* () {
    const service = yield* AuthSettings
    const offer = signupEmailOtpOffer(service, { requireEmailVerification: true })
    if (!offer) throw new Error("Missing email-only signup binding")
    for (const { html, failures } of [
      yield* HtmlServer.renderToHtml(offer.document, {}),
      yield* HtmlServer.renderToHtml(offer.routed, {})
    ]) {
      if (failures.length || !html.includes('name="email"') || html.includes('name="username"') || html.includes('name="department"') !== extra) throw new Error("Incorrect installed signup fields")
    }
  }).pipe(Effect.provide(signupSettings)))
}
const disabled = AuthSettings.layer({ authClient, plugins: [emailOtpPlugin({ signIn: false })] })
const absent = AuthSettings.layer({ authClient })
for (const [layer, segment, expected] of [
  [authSettings, "email-otp", true], [authSettings, "code", false],
  [settings, "code", true], [settings, "email-otp", false],
  [disabled, "email-otp", false], [absent, "email-otp", false]
] as const) {
  if (Effect.runSync(isEmailOtpPath(segment).pipe(Effect.provide(layer))) !== expected) throw new Error("Incorrect guide route policy: " + segment)
}
Effect.runSync(Effect.gen(function* () {
  const service = yield* AuthSettings
  const offers = signupEmailOtpOffer(service, { requireEmailVerification: true })
  if (!offers?.document || !offers.routed || signupEmailOtpOffer(service, { requireEmailVerification: false })) throw new Error("Incorrect signup offer binding")
  const options = Option.getOrThrow(readEmailOtpOptions(service))
  if (options.enabledViewPaths.emailOtp !== "code" || options.otpLength !== 4 || !options.verifyCurrentEmail) throw new Error("Registration options lost")
  Option.getOrThrow(yield* emailOtpFromSettings)
  Option.getOrThrow(yield* verifyEmailOtpFromSettings)
  Option.getOrThrow(yield* forgotPasswordOtpFromSettings)
  Option.getOrThrow(yield* resetPasswordOtpFromSettings)
  Option.getOrThrow(yield* setPasswordOtpFromSettings)
  const Change = Option.getOrThrow(yield* changeEmailOtpFromSettings)
  return makeAccountSettings(undefined, h => Change(h, { key: "change-email-otp", props: {} }))
}).pipe(Effect.provide(settings)))
`
      )
      const wrapper = join(cwd, "src/components/auth/email-otp-plugin.ts")
      const compile = () =>
        exec(join(modules, ".bin/tsc"), ["--noEmit"], options)
      await rename(wrapper, `${wrapper}.withheld`)
      try {
        await assert.rejects(compile, (error: unknown) => {
          assert.ok(error instanceof Error)
          for (const name of ["app-layers", "auth-route"]) {
            assert.match(
              error.message,
              new RegExp(
                `src/${name}\\.ts\\(\\d+,\\d+\\): error TS2307: Cannot find module '@/components/auth/email-otp-plugin'`,
                "u"
              )
            )
          }
          return true
        })
      } finally {
        await rename(`${wrapper}.withheld`, wrapper)
      }
      await compile()
      await exec("bun", ["--no-env-file", "src/usage.ts"], options)
      await checkOwnerForm(options)
      console.log(
        `${scope} ${mode}: locked CLI install, byte comparison, ${sampleCount} literal guide samples, missing-wrapper TS2307, route policy and settings instantiation passed`
      )
    }
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
