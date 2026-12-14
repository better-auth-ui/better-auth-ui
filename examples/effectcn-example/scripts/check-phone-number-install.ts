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
const scratch = await mkdtemp(join(tmpdir(), "effectcn-phone-number-install-"))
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

async function installGuideExamples() {
  const guide = await readFile(
    new URL(
      "../../../apps/docs/content/docs/effectcn/plugins/phone-number.mdx",
      import.meta.url
    ),
    "utf8"
  )
  const examples = [
    ...guide.matchAll(/^```ts title="([\w/-]+\.ts)"\r?\n([\s\S]*?)^```\s*$/gmu)
  ]
  assert.equal(
    examples.length,
    [...guide.matchAll(/^\s*```(?:ts|tsx|typescript)\b/gmu)].length,
    "Uncompiled TypeScript fence in Phone Number guide"
  )
  assert.deepEqual(
    examples.map(([, title]) => title),
    [
      "lib/auth.ts",
      "lib/auth-client.ts",
      "app-layers.ts",
      "phone-number-route.ts"
    ]
  )
  for (const [, title, body] of examples) {
    assert.ok(title && body)
    const path = join(cwd, "src", title)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  }
}

const guideSmoke = `
import { createAuth } from "./lib/auth"
import { authClient } from "./lib/auth-client"
import { appLayer } from "./app-layers"
import { validAuthPaths } from "./phone-number-route"
import { AuthSettings, baseAuthViewPaths, SendPhoneNumberOtp, VerifyPhoneNumberOtp, SignInPhoneNumber, RequestPhoneNumberPasswordReset, ResetPhoneNumberPassword, ReadAccountPhone, SendAccountPhoneOtp, VerifyAccountPhone, RemoveAccountPhone } from "@better-auth-ui/effect-ui"
import { readPhoneNumberOptions } from "@/components/auth/phone-number-plugin"
import { Context, Effect, Layer, Option } from "effect"

const delivery = {
  sendOTP: () => { throw new Error("Unexpected verification delivery") },
  sendPasswordResetOTP: () => { throw new Error("Unexpected recovery delivery") }
} satisfies Parameters<typeof createAuth>[0]
const server = createAuth(delivery)
if (!server.options.plugins.some(plugin => plugin.id === "phone-number")) throw new Error("Missing server phone plugin")
for (const method of [authClient.phoneNumber.sendOtp, authClient.phoneNumber.verify, authClient.signIn.phoneNumber, authClient.phoneNumber.requestPasswordReset, authClient.phoneNumber.resetPassword]) {
  if (typeof method !== "function") throw new Error("Missing phone client method")
}
await Effect.scoped(Effect.gen(function* () {
  const context = yield* Layer.build(appLayer)
  const phone = Option.getOrThrow(readPhoneNumberOptions(Context.get(context, AuthSettings)))
  if (!phone.signIn || !phone.passwordSignIn || !phone.passwordReset || !phone.changePhoneNumber) throw new Error("Guide root did not enable documented capabilities")
  Context.get(context, SendPhoneNumberOtp)
  Context.get(context, VerifyPhoneNumberOtp)
  Context.get(context, SignInPhoneNumber)
  Context.get(context, RequestPhoneNumberPasswordReset)
  Context.get(context, ResetPhoneNumberPassword)
  Context.get(context, ReadAccountPhone)
  Context.get(context, SendAccountPhoneOtp)
  Context.get(context, VerifyAccountPhone)
  Context.get(context, RemoveAccountPhone)
  const expected = new Set([...Object.values(baseAuthViewPaths), "phone-number", "phone-number-forgot-password", "phone-number-reset-password"])
  if (validAuthPaths.size !== expected.size || [...expected].some(path => !validAuthPaths.has(path))) throw new Error("Guide route guard admits unexpected paths or omits enabled ones")
})).pipe(Effect.runPromise)
`

const smoke = `
const assert = {
  ok(value: unknown) { if (!value) throw new Error("Installed form assertion failed") },
  equal(actual: unknown, expected: unknown) { if (actual !== expected) throw new Error("Unexpected installed option or field") }
}
import {
  phoneNumberPlugin, readPhoneNumberOptions, phoneNumberSignInFromSettings, PhoneNumberSignInEvent,
  forgotPhoneNumberPasswordFromSettings, ForgotPhoneNumberPasswordEvent,
  resetPhoneNumberPasswordFromSettings, ResetPhoneNumberPasswordEvent, phonePasswordContinuation
} from "./components/auth/phone-number-plugin"
import { ResetPhoneNumberPasswordMessage } from "./components/auth/phone-number/reset-phone-number-password"
import { AuthSettings, SendPhoneNumberOtp, VerifyPhoneNumberOtp, SignInPhoneNumber, SignInPhoneNumberOutcome, RequestPhoneNumberPasswordReset, ResetPhoneNumberPassword } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { TestHost, Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const custom = phoneNumberPlugin({
  countries: ["GB"], defaultCountry: "GB", locale: "fr", otpLength: 4,
  path: "mobile", localization: {sendCode: "Request mobile code"}
})
const fixtureNumber = "2025550100"
const normalized = Redacted.make("+1" + fixtureNumber)
const form = Locator.tag("form")
const submit = (fields: Record<string,string> = {}) => ({ fields, entries: Object.entries(fields) })
const passwordOnly = phoneNumberPlugin({ signIn: false, passwordSignIn: true, passwordReset: true, forgotPasswordPath: "recover-mobile" })
for (const mode of ["absent", "default", "custom", "disabled", "password"] as const) {
  const plugins = {absent: [], default: [phoneNumberPlugin()], custom: [custom], disabled: [phoneNumberPlugin({signIn: false})], password: [passwordOnly]}[mode]
  await Effect.gen(function* () {
    const options = readPhoneNumberOptions(yield* AuthSettings)
    const entry = yield* phoneNumberSignInFromSettings
    const forgot = yield* forgotPhoneNumberPasswordFromSettings
    const reset = yield* resetPhoneNumberPasswordFromSettings
    assert.equal(Option.isSome(forgot), mode === "password")
    assert.equal(Option.isSome(reset), mode === "password")
    assert.equal(Option.isSome(options), mode !== "absent")
    if (mode === "absent" || mode === "disabled") {
      assert.ok(Option.isNone(entry))
      return
    }
    const registered = Option.getOrThrow(options)
    const customized = mode === "custom"
    assert.equal(registered.enabledViewPaths.phoneNumber, customized ? "mobile" : "phone-number")
    assert.equal(registered.otpLength, customized ? 4 : 6)
    const root = yield* TestHost.mount(Option.getOrThrow(entry), {})
    yield* TestHost.settle
    const send = HtmlLocator.role("button", {name: customized ? "Request mobile code" : "Send code"})
    assert.equal(Boolean(root.query(send)), mode !== "password")
    assert.equal(Boolean(root.query(Locator.attr("name", "password"))), mode === "password")
    if (mode === "password") {
      assert.ok(root.query(HtmlLocator.role("button", {name: "Sign In"})))
      assert.ok(root.query(Locator.attr("href", "/auth/recover-mobile")))
    }
    assert.ok(root.query(Locator.text(customized ? "🇬🇧 +44" : "🇺🇸 +1")))
    if (mode === "default" || mode === "password") {
      const scene = yield* HtmlScene.make(Option.getOrThrow(entry), {})
      scene.fire(Locator.attr("name", "phoneNumber"), "input", {value: fixtureNumber})
      if (mode === "password") {
        scene.fire(form, "submit", submit({password:"synthetic-passphrase"}))
          .resolve(SignInPhoneNumber, SignInPhoneNumberOutcome.cases.ChallengeRequired.make({methods:["otp"]}))
          .emitted(PhoneNumberSignInEvent.ChallengeRequired({methods:["otp"]}))
      } else {
        scene.fire(form, "submit", submit()).expectExact(SendPhoneNumberOtp.make({phoneNumber:normalized}))
          .resolve(SendPhoneNumberOtp, "acknowledged")
          .fire(form, "submit", submit({otp:"012345"})).resolve(VerifyPhoneNumberOtp, "signed-in")
          .emitted(PhoneNumberSignInEvent.SignedIn())
      }
    }
    if (customized) {
      assert.ok(root.query(Locator.text("🇬🇧 Royaume-Uni +44")))
      assert.equal(root.query(Locator.attr("value", "US")), undefined)
    }
  }).pipe(Effect.provide(AuthSettings.layer({authClient, plugins})), Effect.provide(TestHost.layer()),
    Effect.provide(SignInPhoneNumber.toLayer(() => Effect.die("Unexpected password sign-in"))),
    Effect.provide(SendPhoneNumberOtp.toLayer(() => Effect.die("Unexpected code request"))),
    Effect.provide(VerifyPhoneNumberOtp.toLayer(() => Effect.die("Unexpected verification"))),
    Effect.scoped, Effect.runPromise)
}

// A fresh tab's optional route-bound continuation, without using the host's storage.
const storage = new Map<string,string>()
Object.defineProperty(globalThis, "sessionStorage", { value: {
  getItem: (key:string) => storage.get(key) ?? null,
  setItem: (key:string,value:string) => storage.set(key,value),
  removeItem: (key:string) => storage.delete(key)
}})
await Effect.gen(function* () {
  const request = yield* HtmlScene.make(Option.getOrThrow(yield* forgotPhoneNumberPasswordFromSettings), {})
  request.fire(Locator.attr("name", "phoneNumber"), "input", {value:fixtureNumber})
    .fire(form, "submit", submit())
    .resolve(RequestPhoneNumberPasswordReset, "acknowledged")
  const event = request.current.emitted[0]
  if (!event || !ForgotPhoneNumberPasswordEvent.is("RequestAcknowledged")(event)) throw new Error("Missing recovery continuation")
  request.emitted(ForgotPhoneNumberPasswordEvent.RequestAcknowledged({phoneNumber: normalized}))
  const continuation = phonePasswordContinuation("/auth/phone-number-reset-password")
  continuation.remember(event.phoneNumber)
  const phoneNumber = continuation.read()
  if (!phoneNumber) throw new Error("Missing stored number")
  const root = yield* TestHost.mount(Option.getOrThrow(yield* resetPhoneNumberPasswordFromSettings), {phoneNumber})
  yield* TestHost.settle
  assert.ok(root.query(Locator.attr("data-slot", "password-strength-meter")))
  assert.equal(root.query(Locator.attr("name", "phoneNumber")), undefined)
  const password = Redacted.make("synthetic-new-passphrase")
  root.send(ResetPhoneNumberPasswordMessage.SubmittedReset({otp:Redacted.make("012345"), password, confirmation:password}))
  yield* TestHost.settle
  assert.equal(root.emitted.length, 1)
  assert.equal(root.emitted[0]?._tag, ResetPhoneNumberPasswordEvent.PasswordReset()._tag)
  continuation.clear()
  assert.equal(continuation.read(), undefined)
}).pipe(Effect.provide(AuthSettings.layer({authClient, plugins:[passwordOnly]})), Effect.provide(TestHost.layer()),
  Effect.provide(ResetPhoneNumberPassword.toLayer(({phoneNumber}) => Redacted.value(phoneNumber) === Redacted.value(normalized) ? Effect.succeed("reset") : Effect.die("Incorrect recovery target"))),
  Effect.scoped, Effect.runPromise)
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
    name: "phone-number-consumer",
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
  await installGuideExamples()
  await writeFile(join(cwd, "src/check-guide.ts"), guideSmoke)
  await compile()
  await run("bun", ["--no-env-file", "src/check-guide.ts"])
  await run("bun", ["--no-env-file", "src/usage.ts"])
  const wrapper = join(cwd, "src/components/auth/phone-number-plugin.ts")
  await rename(wrapper, `${wrapper}.withheld`)
  await assert.rejects(compile, (error) => {
    if (!(error instanceof Error) || !("stdout" in error)) return false
    const diagnostics = String(error.stdout).split("\n")
    return ["src/app-layers.ts", "src/phone-number-route.ts"].every((file) =>
      diagnostics.some(
        (line) =>
          line.startsWith(`${file}(`) &&
          line.includes(
            "error TS2307: Cannot find module '@/components/auth/phone-number-plugin'"
          )
      )
    )
  })
  console.log(
    "Phone Number: locked CLI add, installed OTP/password and recovery, four literal guide modules, root services, enabled routes and withheld-wrapper TS2307 passed"
  )
} finally {
  await rm(scratch, { recursive: true, force: true })
}
