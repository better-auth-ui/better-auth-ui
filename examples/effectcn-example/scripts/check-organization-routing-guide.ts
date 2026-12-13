import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"

const example = fileURLToPath(new URL("../", import.meta.url))
const modules = fileURLToPath(
  new URL("../../../node_modules/", import.meta.url)
)
const guide = new URL(
  "../../../apps/docs/content/docs/effectcn/plugins/organization/index.mdx",
  import.meta.url
)
const decodeItem = Schema.decodeUnknownSync(
  Schema.Struct({
    registryDependencies: Schema.optionalKey(Schema.Array(Schema.String)),
    files: Schema.Array(
      Schema.Struct({ target: Schema.String, content: Schema.String })
    )
  })
)

async function installRegistryFiles(registry: string, consumer: string) {
  const contents = new Map<string, string>()
  const visited = new Set<string>()
  const collect = async (item: string) => {
    assert.equal(join(registry, basename(item)), item)
    if (visited.has(item)) return
    visited.add(item)
    const data: unknown = JSON.parse(await readFile(item, "utf8"))
    const { files, registryDependencies = [] } = decodeItem(data)
    for (const { target, content } of files) {
      assert.match(target, /^~\/src\/(?:[\w-]+\/)*[\w.-]+\.(?:ts|css)$/u)
      const alreadyInstalled = contents.get(target)
      if (alreadyInstalled !== undefined)
        assert.equal(alreadyInstalled, content)
      contents.set(target, content)
    }
    await Promise.all(
      registryDependencies.map((dependency) => collect(dependency))
    )
  }
  await Promise.all(
    ["organization-plugin.json", "auth-view.json"].map((name) =>
      collect(join(registry, name))
    )
  )
  await Promise.all(
    [...contents].map(async ([target, content]) => {
      const file = join(consumer, target.slice(2))
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, content)
    })
  )
}

const setupFiles = [
  "auth.ts",
  "auth-client.ts",
  "app-layers.ts",
  "application.ts",
  "auth-paths.ts",
  "organization-header.ts",
  "organizations-settings.ts",
  "organization-page.ts"
]
const routingFiles = [
  "organization-routing.ts",
  "organization-page-loader.ts",
  "workspace-routes.ts"
]

function snippets(markdown: string) {
  const files = new Map<string, string>()
  const expected = new Set([...setupFiles, ...routingFiles])
  for (const [, file, source] of markdown.matchAll(
    /^```ts title="([\w-]+\.ts)"\n([\s\S]*?)\n```$/gmu
  )) {
    if (!file || !expected.has(file)) continue
    assert.ok(source && !files.has(file), file)
    files.set(file, source)
  }
  assert.deepEqual(new Set(files.keys()), expected)
  return files
}

const routingExercise = `import assert from "node:assert/strict"
import { resolveOrganizationRoutes } from "@/components/auth/organization/organization-plugin"
import { auth } from "./auth"
import { loadOrganizationPage } from "./organization-page-loader"
import { readOrganizationPath, routes } from "./organization-routing"
import { viewPaths, workspaceDestination } from "./workspace-routes"

const url = (path: string) => new URL(path, "http://localhost")
const settings = { page: "settings", slug: "south" }
const people = { page: "people", slug: "south" }
assert.deepEqual(readOrganizationPath(url("/organization/@south/settings?source=bookmark#profile")), settings)
assert.deepEqual(readOrganizationPath(url("/organization/@south/people")), people)
assert.deepEqual(readOrganizationPath(url("/settings/organizations")), { page: "organizations" })
for (const path of ["/settings/account", "/organization/@/settings", "/organization/@south/unknown", "/organization/@south/people/extra"]) {
  assert.equal(readOrganizationPath(url(path)), undefined)
}
assert.equal(routes.href("south", "settings"), "/organization/@south/settings")

const missing = await loadOrganizationPage(new Request(url("/organization/@south/unknown")))
assert.ok(missing instanceof Response)
assert.equal(missing.status, 404)
assert.equal(await missing.text(), "")
const signedOut = await loadOrganizationPage(new Request(url("/organization/@south/settings?source=bookmark")))
assert.ok(signedOut instanceof Response)
assert.equal(signedOut.status, 303)
assert.equal(signedOut.headers.get("Location"), "/auth/sign-in?redirectTo=%2Forganization%2F%40south%2Fsettings%3Fsource%3Dbookmark")
assert.equal(signedOut.headers.get("Cache-Control"), "private, no-store")

const rolesRequest = new Request(url("/organization/@south/roles"))
const loadRoles = (enabled: boolean) => loadOrganizationPage(rolesRequest, enabled)
const disabled = await loadRoles(false)
assert.ok(disabled instanceof Response)
assert.equal(disabled.status, 404)
const signedOutRoles = await loadRoles(true)
assert.ok(signedOutRoles instanceof Response)
assert.equal(signedOutRoles.status, 303)
let memberships = [{ slug: "south", id: "south-id", name: "South" }]
Object.defineProperty(auth, "api", { value: {
  getSession: async () => ({ session: { activeOrganizationId: "north-id" } }),
  listOrganizations: async () => memberships
} })
assert.deepEqual(await loadRoles(true), { page: "roles", slug: "south", organizationId: "south-id", organizationName: "South" })
memberships = []
const notMember = await loadRoles(true)
assert.ok(notMember instanceof Response)
assert.equal(notMember.status, 404)

const custom = resolveOrganizationRoutes({ slugPrefix: "@", viewPaths })
assert.equal(custom.organizationsHref, "/settings/workspaces")
assert.deepEqual(custom.read("/settings/organizations"), custom.read(custom.organizationsHref))
assert.equal(custom.href("south", "settings"), "/organization/@south/profile")
assert.deepEqual(custom.read("/organization/@south/profile"), settings)
assert.deepEqual(custom.read("/organization/@south/settings"), settings)
assert.equal(workspaceDestination(custom, "south"), "/organization/@south/members")
assert.deepEqual(custom.read("/organization/@south/members"), people)
assert.deepEqual(custom.read("/organization/@south/people"), people)
assert.equal(workspaceDestination(custom, null), "/settings/security")
`

const setupExercise = `import assert from "node:assert/strict"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Fiber, Layer } from "effect"
import { organizationAuthViewPaths, readOrganizationOptions, resolveOrganizationRoutes, type OrganizationOptions } from "@/components/auth/organization/organization-plugin"
import { authSettings } from "./app-layers"
import { startApplication } from "./application"
import { isValidAuthPath } from "./auth-paths"
import { organizationHeader } from "./organization-header"
import { startOrganizationPage } from "./organization-page"
import { startOrganizationsSettings } from "./organizations-settings"

const { acceptInvitation } = organizationAuthViewPaths
assert.equal(acceptInvitation, "accept-invitation")
assert.equal(isValidAuthPath(acceptInvitation), true)
assert.equal(isValidAuthPath("sign-in"), true)
assert.equal(isValidAuthPath("not-an-auth-path"), false)
const invitationOverride = { auth: { acceptInvitation: "join-team" } }
assert.equal(isValidAuthPath("join-team"), false)
assert.equal(isValidAuthPath("join-team", invitationOverride), true)
assert.equal(isValidAuthPath(acceptInvitation, invitationOverride), false)
assert.equal(isValidAuthPath("sign-in", invitationOverride), true)
assert.equal(resolveOrganizationRoutes({ viewPaths: invitationOverride }).acceptInvitationHref, "/auth/join-team")
assert.throws(() => isValidAuthPath("sign-in", { auth: { acceptInvitation: "sign-in" } }), { message: "Invalid organization view paths" })

const options = await Effect.runPromise(AuthSettings.pipe(
  Effect.provide(authSettings),
  Effect.map(readOrganizationOptions)
))
assert.deepEqual(options, { slug: null, slugPrefix: "@" })
const mounted = Promise.withResolvers<OrganizationOptions>()
const application = startApplication((availableOptions) => {
  mounted.resolve(availableOptions)
  return Layer.empty
})
try {
  assert.deepEqual(await Effect.runPromise(Effect.raceFirst(Effect.promise(() => mounted.promise), Fiber.join(application))), options)
} finally {
  await Effect.runPromise(Fiber.interrupt(application))
}
assert.ok(Layer.isLayer(organizationHeader({} as HTMLElement, { ...options, slug: "south" })))
assert.equal(typeof startOrganizationsSettings, "function")
assert.equal(typeof startOrganizationPage, "function")
`

const files = snippets(
  `${await readFile(guide, "utf8")}\n${await readFile(new URL("adapter-reference.mdx", guide), "utf8")}`
)
const scratch = await mkdtemp(join(tmpdir(), "effectcn-organization-routing-"))
try {
  const registry = join(scratch, "registry")
  const consumer = join(scratch, "consumer")
  await mkdir(consumer)
  execFileSync(
    "bun",
    ["--no-env-file", "scripts/build-registry.ts", "--local", registry],
    {
      cwd: example,
      stdio: "inherit"
    }
  )
  await installRegistryFiles(registry, consumer)
  await symlink(modules, join(consumer, "node_modules"), "junction")
  await writeFile(
    join(consumer, "tsconfig.json"),
    JSON.stringify({
      extends: join(example, "tsconfig.json"),
      include: ["*.ts"],
      compilerOptions: { paths: { "@/*": ["./src/*"] } }
    })
  )
  const check = async ({
    names,
    exercise,
    stage
  }: {
    readonly names: readonly string[]
    readonly exercise: string
    readonly stage: string
  }) => {
    for (const file of names) {
      const source = files.get(file)
      assert.ok(source, file)
      await writeFile(join(consumer, file), `${source}\n`)
    }
    await writeFile(join(consumer, "exercise.ts"), exercise)
    execFileSync(
      "bun",
      ["--no-env-file", "x", "--no-install", "tsc", "-p", "tsconfig.json"],
      { cwd: consumer, stdio: "inherit" }
    )
    execFileSync("bun", ["--no-env-file", "exercise.ts"], {
      cwd: consumer,
      env: {
        ...process.env,
        BETTER_AUTH_URL: "http://localhost",
        BETTER_AUTH_SECRET: "synthetic-doc-check-fixture-not-a-real-secret"
      },
      stdio: "inherit"
    })
    console.log(
      `Organization guide ${stage}: literal snippets type-checked against registry files; exercise passed`
    )
  }
  await check({ names: setupFiles, exercise: setupExercise, stage: "Setup" })
  await check({
    names: routingFiles,
    exercise: routingExercise,
    stage: "routing"
  })
} finally {
  await rm(scratch, { recursive: true })
}
