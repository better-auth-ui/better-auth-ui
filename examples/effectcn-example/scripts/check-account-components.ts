// Local-only consumer proof: registry package dependencies are already installed
// by the workspace, so use bare names in the disposable CLI registry to keep
// shadcn from running a package manager for a version-pinned dependency.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const example = fileURLToPath(new URL("../", import.meta.url))
const repository = fileURLToPath(new URL("../../../", import.meta.url))
const docs = join(repository, "apps/docs/content/docs/effectcn")
const nodeModules = join(repository, "node_modules")
const scratch = await mkdtemp(join(tmpdir(), "effectcn-account-cli-"))

function invoke(cwd: string, program: string, ...args: string[]) {
  const result = spawnSync(program, args, {
    cwd,
    encoding: "utf8",
    timeout: 20_000
  })
  assert.equal(
    result.status,
    0,
    `${args.join(" ")}\n${result.stderr}\n${result.stdout}\n${result.error ?? ""}`
  )
  return result.stdout
}

const entries = [
  [
    "user-profile",
    "components/settings/account/user-profile",
    "userProfileDemo"
  ],
  [
    "change-email",
    "components/settings/account/change-email",
    "changeEmailDemo"
  ],
  [
    "account-settings",
    "components/settings/account/account-settings",
    "accountSettingsDemo"
  ],
  ["settings", "components/settings/settings", "settingsDemo"],
  [
    "security-settings",
    "components/settings/security/security-settings",
    "securitySettingsDemo"
  ],
  [
    "change-password",
    "components/settings/security/change-password",
    "changePasswordDemo"
  ],
  [
    "linked-accounts",
    "components/settings/security/linked-accounts",
    "linkedAccountsDemo"
  ],
  [
    "active-sessions",
    "components/settings/security/active-sessions",
    "activeSessionsDemo"
  ],
  ["organizations", "plugins/organization/organizations", "organizationsDemo"],
  [
    "create-organization-dialog",
    "plugins/organization/create-organization-dialog",
    "createOrganizationDialogDemo"
  ],
  [
    "organization-switcher",
    "plugins/organization/organization-switcher",
    "organizationSwitcherDemo"
  ],
  [
    "organization-profile",
    "plugins/organization/organization-profile",
    "organizationProfileDemo"
  ],
  [
    "change-organization-logo",
    "plugins/organization/change-organization-logo",
    "changeOrganizationLogoDemo"
  ],
  [
    "organization-people",
    "plugins/organization/organization-people",
    "organizationPeopleDemo"
  ],
  [
    "organization-members",
    "plugins/organization/organization-members",
    "organizationMembersDemo"
  ],
  [
    "organization-invitations",
    "plugins/organization/organization-invitations",
    "organizationInvitationsDemo"
  ],
  [
    "user-invitations",
    "plugins/organization/user-invitations",
    "userInvitationsDemo"
  ],
  [
    "invite-member-dialog",
    "plugins/organization/invite-member-dialog",
    "inviteMemberDialogDemo"
  ],
  [
    "organization-danger-zone",
    "plugins/organization/organization-danger-zone",
    "organizationDangerZoneDemo"
  ],
  [
    "organization-plugin",
    "plugins/organization/organization-danger-zone",
    "organizationDangerZoneDemo"
  ],
  [
    "leave-organization-dialog",
    "plugins/organization/leave-organization-dialog",
    "leaveOrganizationDialogDemo"
  ],
  [
    "delete-organization-dialog",
    "plugins/organization/delete-organization-dialog",
    "deleteOrganizationDialogDemo"
  ]
] as const

function dependencyNames(value: unknown) {
  assert.ok(value === undefined || globalThis.Array.isArray(value))
  if (value === undefined) return undefined
  return value.map((name: unknown) => {
    assert.ok(typeof name === "string", "Expected dependency name")
    return name
  })
}

try {
  for (const mode of ["legacy", "effectcn"] as const) {
    const registry = join(scratch, mode)
    invoke(
      example,
      "node",
      "scripts/build-registry.ts",
      "--local",
      registry,
      ...(mode === "effectcn" ? ["--effectcn"] : [])
    )
    for (const file of await readdir(registry)) {
      const path = join(registry, file)
      const item: unknown = JSON.parse(await readFile(path, "utf8"))
      assert.ok(typeof item === "object" && item !== null)
      const dependencies =
        "dependencies" in item ? dependencyNames(item.dependencies) : undefined
      const registryDependencies =
        "registryDependencies" in item
          ? dependencyNames(item.registryDependencies)
          : undefined
      await writeFile(
        path,
        JSON.stringify({
          ...item,
          dependencies: dependencies?.map((name) =>
            name.replace(/@\^?\d.*$/u, "")
          ),
          registryDependencies: registryDependencies?.map((name) =>
            name.startsWith("@effectcn/")
              ? join(
                  registry,
                  `primitive-${name.slice("@effectcn/".length)}.json`
                )
              : name
          )
        })
      )
    }
    // Substitute only the external namespace for locally available EffectCN
    // primitives. The component payloads and local graph come from the builder.
    for (const [name, target] of [
      ["button", "src/ui/button.ts"],
      ["input", "src/ui/input.ts"],
      ["separator", "src/ui/separator.ts"],
      ["cn", "src/lib/cn.ts"]
    ] as const) {
      await writeFile(
        join(registry, `primitive-${name}.json`),
        JSON.stringify({
          name: `primitive-${name}`,
          type: "registry:component",
          registryDependencies:
            name === "cn" ? [] : [join(registry, "primitive-cn.json")],
          files: [
            {
              path: target,
              type: "registry:file",
              target: `~/${target}`,
              content: await readFile(join(example, target), "utf8")
            }
          ]
        })
      )
    }
    for (const [item, page, exported] of entries) {
      const consumer = join(scratch, `${mode}-${item}`)
      await mkdir(join(consumer, "src/styles"), { recursive: true })
      await symlink(nodeModules, join(consumer, "node_modules"), "junction")
      await writeFile(
        join(consumer, "package.json"),
        JSON.stringify({
          name: "account-component-consumer",
          type: "module",
          dependencies: {
            effect: "4.2.0",
            "tailwind-merge": "3.4.0",
            "@better-auth-ui/core": "1.7.35",
            "@better-auth-ui/effect-ui": "1.7.35"
          },
          imports: { "#ui/*": "./src/ui/*.ts", "#lib/*": "./src/lib/*.ts" }
        })
      )
      await writeFile(
        join(consumer, "tsconfig.json"),
        JSON.stringify({
          files: [
            "usage.ts",
            ...(item === "organization-plugin"
              ? ["src/components/auth/organization/index.ts"]
              : [])
          ],
          compilerOptions: {
            strict: true,
            target: "ES2022",
            module: "Preserve",
            moduleResolution: "Bundler",
            skipLibCheck: true,
            paths: {
              "@/*": ["./src/*"],
              "#ui/*": ["./src/ui/*"],
              "#lib/*": ["./src/lib/*"]
            }
          }
        })
      )
      await writeFile(
        join(consumer, "src/styles/effectcn.css"),
        '@import "tailwindcss";\n'
      )
      await writeFile(
        join(consumer, "components.json"),
        await readFile(join(example, "components.json"), "utf8")
      )
      invoke(
        consumer,
        "node",
        join(nodeModules, "shadcn/dist/index.js"),
        "add",
        join(registry, `${item}.json`),
        "--yes",
        "--overwrite"
      )
      const document = await readFile(join(docs, `${page}.mdx`), "utf8")
      const snippet = /```ts\n([\s\S]+?)\n```/u.exec(document)?.[1]
      assert.ok(snippet, `${page}: missing TypeScript usage`)
      await writeFile(join(consumer, "usage.ts"), snippet)
      await writeFile(
        join(consumer, "check.ts"),
        `import assert from "node:assert/strict"\nimport { ${exported} } from "./usage"\nassert.equal(typeof ${exported}, "function")\n`
      )
      invoke(consumer, join(nodeModules, ".bin/tsc"), "--noEmit")
      invoke(consumer, "bun", "--no-env-file", "check.ts")
      console.log(
        `${mode}/${item}: installed with shadcn, typechecked and loaded literal docs snippet`
      )
    }
  }
} finally {
  await rm(scratch, { recursive: true })
}
