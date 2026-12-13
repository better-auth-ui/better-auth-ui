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
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Array, Schema } from "effect"

const isItem = Schema.is(
  Schema.Struct({
    dependencies: Schema.optionalKey(Schema.Array(Schema.String)),
    devDependencies: Schema.optionalKey(Schema.Array(Schema.String)),
    registryDependencies: Schema.optionalKey(Schema.Array(Schema.String)),
    files: Schema.Array(
      Schema.Struct({ target: Schema.String, content: Schema.String })
    )
  })
)
const version = "4.2.0"
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = join(example, "../../node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-email-install-"))
const fixture = join(scratch, "workspace/examples/effectcn-example")
const registry = join(scratch, "workspace/apps/docs/public/r/effectcn")
const templates = [
  {
    name: "reset-password",
    component: "ResetPasswordEmail",
    label: "Reset password",
    action: "reset-password"
  },
  {
    name: "email-verification",
    component: "EmailVerificationEmail",
    label: "Verify email address",
    action: "verify-email"
  },
  {
    name: "magic-link",
    component: "MagicLinkEmail",
    label: "Sign in to",
    action: "verify"
  },
  { name: "otp", component: "OtpEmail" },
  {
    name: "change-email-confirmation",
    component: "ChangeEmailConfirmationEmail",
    field: "url",
    label: "Approve email change",
    sample:
      "https://better-auth-ui.com/api/auth/change-email/verify?token=example-token",
    detail: "new@example.com"
  },
  {
    name: "delete-account-verification",
    component: "DeleteAccountVerificationEmail",
    field: "url",
    label: "Delete my account",
    sample:
      "https://better-auth-ui.com/api/auth/delete-user/callback?token=example-token",
    detail: "user@example.com"
  },
  {
    name: "email-changed",
    component: "EmailChangedEmail",
    field: "revertURL",
    label: "Email address changed",
    sample: "https://better-auth-ui.com/revert-email",
    detail: "old@example.com"
  },
  {
    name: "password-changed",
    component: "PasswordChangedEmail",
    field: "secureAccountURL",
    label: "Password changed successfully",
    sample: "https://better-auth-ui.com/secure-account",
    detail: "user@example.com"
  },
  {
    name: "new-device",
    component: "NewDeviceEmail",
    field: "secureAccountLink",
    label: "Secure my account",
    sample: "https://better-auth-ui.com/secure-account",
    detail: "Chrome 120.0"
  },
  {
    name: "organization-invitation",
    component: "OrganizationInvitationEmail",
    field: "url",
    label: "Acme Inc.",
    sample:
      "https://better-auth-ui.com/auth/accept-invitation?invitationId=example",
    detail: "jane@example.com"
  }
] as const
const env = {
  HOME: scratch,
  PATH: `${scratch}${delimiter}${process.env["PATH"]}`,
  REGISTRY_URL: ""
}
const run = (cwd: string, program: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    execFile(
      program,
      args,
      { cwd, env, timeout: 60_000 },
      (error, stdout, stderr) => {
        if (error)
          reject(
            new Error(`${error.message}\n${stdout}${stderr}`, { cause: error })
          )
        else resolve()
      }
    )
  })

const link = (value: string) => `href="${value}"`

async function verify(
  mode: "direct" | "namespace",
  template: (typeof templates)[number]
) {
  const { name, component } = template
  const cwd = join(scratch, mode, name)
  await mkdir(join(cwd, "src"), { recursive: true })
  const source = join(modules, "effect")
  const manifest: unknown = JSON.parse(
    await readFile(join(source, "package.json"), "utf8")
  )
  assert.ok(manifest && typeof manifest === "object" && "version" in manifest)
  assert.equal(manifest.version, version)
  await mkdir(join(cwd, "node_modules"))
  await symlink(source, join(cwd, "node_modules/effect"), "junction")
  const json = (file: string, value: unknown) =>
    writeFile(join(cwd, file), JSON.stringify(value))
  await json("package.json", {
    name,
    private: true,
    type: "module",
    packageManager: "npm@11.0.0",
    dependencies: { effect: version }
  })
  await json("tsconfig.json", {
    compilerOptions: {
      strict: true,
      module: "Preserve",
      moduleResolution: "Bundler",
      target: "ESNext",
      exactOptionalPropertyTypes: true,
      types: [],
      skipLibCheck: true,
      paths: { "@/*": ["./src/*"] }
    },
    include: ["src"]
  })
  await json("components.json", {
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
      "@better-auth-ui": `${env.REGISTRY_URL}/effectcn/namespace/{name}.json`
    }
  })
  await writeFile(join(cwd, "src/index.css"), '@import "tailwindcss";\n')
  const item = `${name}-email`
  await run(cwd, process.execPath, [
    join(modules, "shadcn/dist/index.js"),
    "add",
    mode === "namespace"
      ? `@better-auth-ui/${item}`
      : `${env.REGISTRY_URL}/effectcn/${item}.json`,
    "--yes"
  ])
  for (const file of [`${name}.ts`, "email-layout.ts"]) {
    const path = `src/components/auth/email/${file}`
    assert.deepEqual(
      await readFile(join(cwd, path)),
      await readFile(join(example, path)),
      path
    )
  }
  const guide = await readFile(
    join(
      example,
      `../../apps/docs/content/docs/effectcn/components/email/${item}.mdx`
    ),
    "utf8"
  )
  const snippets = [
    ...guide.matchAll(/^```(?:ts|typescript)\b[^\n]*\n([\s\S]*?)^```\s*$/gmu)
  ]
  const hasServerSetup =
    name === "change-email-confirmation" ||
    name === "delete-account-verification" ||
    name === "organization-invitation"
  assert.equal(snippets.length, hasServerSetup ? 2 : 1, item)
  if (hasServerSetup) {
    const server = snippets[1]?.[1]
    assert.ok(server)
    await symlink(
      join(modules, "better-auth"),
      join(cwd, "node_modules/better-auth"),
      "junction"
    )
    await writeFile(join(cwd, "src/auth.ts"), server)
  }
  const snippet = snippets[0]?.[1]
  assert.ok(snippet)
  const url = `https://example.invalid/${name}`
  const email = "user@example.invalid"
  const sample =
    "sample" in template
      ? [template.label, link(template.sample), template.detail]
      : template.name === "otp"
        ? ["123456", "mailto:user@example.com"]
        : [
            template.label,
            link(
              `https://better-auth-ui.com/auth/${template.action}?token=example-token`
            ),
            "mailto:user@example.com"
          ]
  const field = "field" in template ? template.field : "url"
  const props =
    template.name === "otp"
      ? { verificationCode: "001234", email }
      : {
          [field]: url,
          ...("sample" in template
            ? {
                appName: "Example",
                organizationName: "Example",
                supportEmail: email
              }
            : { email })
        }
  const expected =
    template.name === "otp"
      ? ["001234", `mailto:${email}`]
      : "sample" in template
        ? [link(url)]
        : [template.label, link(url), `mailto:${email}`]
  await writeFile(
    join(cwd, "src/render.ts"),
    `${snippet}
function checkHtml(output: string, expected: readonly string[]) {
  if (!expected.every(value => output.includes(value)) || /<script|~props/u.test(output)) {
    throw new Error("Incorrect ${component} HTML")
  }
}
checkHtml(html, ${JSON.stringify(sample)})
const testProps = ${JSON.stringify(props)}
const testHtml = await Effect.runPromise(render${component}(testProps))
checkHtml(testHtml, ${JSON.stringify(expected)})
`
  )
  await run(cwd, join(modules, ".bin/tsc"), ["--noEmit"])
  await run(cwd, "bun", ["--no-env-file", "src/render.ts"])
  console.log(
    `${mode}: ${item} CLI install, two source matches, strict guide typecheck and render passed`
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
  await run(fixture, process.execPath, ["scripts/build-registry.ts"])
  // The real CLI may request installation only of already linked, locked packages.
  await writeFile(
    join(scratch, "npm"),
    `#!/usr/bin/env node
const assert = require("node:assert/strict")
const {dependencies} = require(process.cwd() + "/package.json")
const [action, separator, ...specs] = process.argv.slice(2)
assert.equal(action, "install")
assert.equal(separator, "--")
for (const spec of specs) assert.ok(Object.entries(dependencies).some(([name, version]) => spec === name + "@" + version), spec)
`,
    { mode: 0o755 }
  )
  const payloads = new Map<string, string>()
  const mirror = createServer((req, res) => {
    const payload = payloads.get(req.url ?? "")
    if (!payload) {
      res.writeHead(404).end()
      return
    }
    res.setHeader("content-type", "application/json")
    res.end(payload)
  })
  mirror.listen(0, "127.0.0.1")
  await once(mirror, "listening")
  try {
    const address = mirror.address()
    assert.ok(address && typeof address !== "string")
    env.REGISTRY_URL = `http://127.0.0.1:${address.port}/r`
    payloads.set(
      "/r/colors/neutral.json",
      JSON.stringify({
        inlineColors: { light: {}, dark: {} },
        cssVars: {},
        inlineColorsTemplate: "",
        cssVarsTemplate: ""
      })
    )
    for (const mode of ["direct", "namespace"] as const) {
      for (const item of [
        ...Array.map(templates, ({ name }) => `${name}-email`),
        "email-shared"
      ]) {
        const file = `${mode === "namespace" ? "namespace/" : ""}${item}.json`
        const body = await readFile(join(registry, file), "utf8")
        const data: unknown = JSON.parse(body)
        assert.ok(isItem(data), file)
        const shared = item === "email-shared"
        const path = `src/components/auth/email/${shared ? "email-layout" : item.slice(0, -"-email".length)}.ts`
        assert.deepEqual(
          data.dependencies ?? [],
          shared ? [`effect@${version}`] : [],
          file
        )
        assert.deepEqual(data.devDependencies ?? [], [], file)
        const dependency =
          mode === "namespace"
            ? "@better-auth-ui/email-shared"
            : "https://better-auth-ui.com/r/effectcn/email-shared.json"
        assert.deepEqual(
          data.registryDependencies ?? [],
          shared ? [] : [dependency],
          file
        )
        assert.deepEqual(
          data.files.map((f) => f.target),
          [`~/${path}`],
          file
        )
        assert.equal(
          data.files[0]?.content,
          await readFile(join(example, path), "utf8"),
          file
        )
        payloads.set(
          `/r/effectcn/${file}`,
          mode === "direct" && !shared
            ? JSON.stringify({
                ...data,
                registryDependencies: [
                  `${env.REGISTRY_URL}/effectcn/email-shared.json`
                ]
              })
            : body
        )
      }
      for (const template of templates) await verify(mode, template)
    }
  } finally {
    await mirror[Symbol.asyncDispose]()
  }
} finally {
  await rm(scratch, { recursive: true, force: true })
}
