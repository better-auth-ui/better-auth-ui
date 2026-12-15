import { Array, Order, pipe, Record } from "effect"
import assert from "node:assert/strict"
import { spawnSync, type SpawnSyncReturns } from "node:child_process"
import {
  copyFile,
  cp,
  symlink,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile
} from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const projectSource = (content: string, target: string) => {
  let prefix = "../"
  if (
    target.startsWith("src/components/auth/settings/security/") ||
    target.startsWith("src/components/auth/oauth-provider/management/") ||
    target.startsWith("src/components/auth/agent-auth/grants/") ||
    target.startsWith("src/components/auth/agent-auth/approval/")
  ) {
    prefix = "../../../"
  } else if (
    /^src\/components\/auth\/(?:admin|anonymous|billing|dash|sso|device-authorization|email-otp|magic-link|multi-session|siwe|passkey|personal-api-keys|organization-api-keys|security-delete-account|security-passkeys|phone-number|sign-(?:in|up)|settings|organization|security-two-factor)\//u.test(
      target
    )
  ) {
    prefix = "../../"
  }
  return content
    .replaceAll(/\bfrom "#ui\/toast"/gu, 'from "./toast-visual"')
    .replaceAll(/\bfrom "#((?:ui|lib)\/[\w/-]+)"/gu, `from "${prefix}$1"`)
}

const kitLeafAddress = (name: string) =>
  `https://better-auth-ui.com/r/effect-ui-kit/${name}.json`

const builder = fileURLToPath(new URL("build-registry.ts", import.meta.url))

const signInRoleFiles = [
  "auth/sign-in/definition.ts",
  "auth/sign-in/init.ts",
  "auth/sign-in/commands.ts",
  "auth/sign-in/update.ts",
  "auth/sign-in/credentials.ts",
  "auth/sign-in/methods.ts",
  "auth/sign-in/view.ts",
  "auth/sign-in/styles.ts"
] as const

const signInFiles = [
  "auth/sign-in.ts",
  "auth/sign-in-with-username.ts",
  "auth/sign-in.css",
  ...signInRoleFiles
] as const

const signUpRoleFiles = [
  "auth/sign-up/definition.ts",
  "auth/sign-up/init.ts",
  "auth/sign-up/commands.ts",
  "auth/sign-up/update.ts",
  "auth/sign-up/view.ts"
] as const

const settingsFiles = [
  "account-settings",
  "appearance",
  "commands",
  "definition",
  "manage-accounts",
  "theme-preview",
  "update",
  "view"
]

const standaloneSettingsFiles = {
  "account-settings-shared": [
    "init",
    "read-account",
    "shared-definition",
    "shared-update",
    "shared-view",
    "styles"
  ],
  "user-profile": [
    "user-profile",
    "profile",
    "profile-update",
    "avatar-command",
    "action-menu"
  ],
  "change-email": ["change-email-component", "change-email", "email-update"],
  settings: ["settings"]
} as const

const settingsTargets = (names: readonly string[]) =>
  Array.map(
    names,
    (name) =>
      [
        `auth/settings/${name}.ts`,
        `src/components/auth/settings/${name}.ts`
      ] as const
  )

const securityFiles = {
  "security-settings-shared": settingsTargets([
    "security/commands",
    "security/configuration",
    "security/presentation",
    "security-live-layer"
  ]),
  "change-password": settingsTargets([
    "security/change-password",
    "security/password-validation"
  ]),
  "linked-accounts": settingsTargets(["security/linked-accounts"]),
  "active-sessions": settingsTargets(["security/active-sessions"]),
  "security-settings": settingsTargets(["security/security-settings"])
} as const

const authTargets = (...names: string[]) =>
  Array.map(
    names,
    (name) => [`auth/${name}.ts`, `src/components/auth/${name}.ts`] as const
  )

const emailFiles = {
  "reset-password-email": authTargets("email/reset-password"),
  "email-verification-email": authTargets("email/email-verification"),
  "magic-link-email": authTargets("email/magic-link"),
  "otp-email": authTargets("email/otp"),
  "change-email-confirmation-email": authTargets(
    "email/change-email-confirmation"
  ),
  "delete-account-verification-email": authTargets(
    "email/delete-account-verification"
  ),
  "email-changed-email": authTargets("email/email-changed"),
  "password-changed-email": authTargets("email/password-changed"),
  "new-device-email": authTargets("email/new-device"),
  "organization-invitation-email": authTargets("email/organization-invitation"),
  "email-shared": authTargets("email/email-layout")
} as const

const multiSessionFiles = authTargets(
  "multi-session-plugin",
  ...Array.map(
    Array.sort(
      await readdir(
        new URL("../src/components/auth/multi-session/", import.meta.url)
      ),
      Order.String
    ),
    (file) => `multi-session/${file.slice(0, -3)}`
  )
)

const twoFactorFiles = {
  "two-factor-plugin": [
    ...authTargets("two-factor-plugin"),
    ["lib/auth/two-factor-methods.ts", "src/lib/auth/two-factor-methods.ts"]
  ],
  "two-factor-challenge": authTargets(
    "security-two-factor-challenge/two-factor-challenge",
    "security-two-factor-challenge/challenge-card"
  ),
  "two-factor-settings": authTargets(
    "security-two-factor/two-factor-settings",
    "security-two-factor/dialog",
    "security-two-factor/contract"
  )
}

const organizationTargets = (names: readonly string[]) =>
  Array.map(
    names,
    (name) =>
      [
        `auth/organization/${name}.ts`,
        `src/components/auth/organization/${name}.ts`
      ] as const
  )

const organizationFiles = {
  "organization-presentation": organizationTargets([
    "presentation",
    "logo-image"
  ]),
  "organization-shared": [
    ...organizationTargets(["commands", "live", "organization-slug-check"]),
    ["auth/organization/route-config.ts", "src/organization-route-config.ts"]
  ],
  "create-organization-dialog": organizationTargets([
    "create-organization-dialog"
  ]),
  "organization-switcher": organizationTargets(["organization-switcher"]),
  "team-switcher": organizationTargets([
    "team-switcher",
    "team-switcher-commands",
    "team-switcher-live"
  ]),
  "organization-teams": organizationTargets([
    "organization-teams",
    "team-catalogue-commands",
    "team-catalogue-live",
    "team-roster-commands",
    "team-roster-dialog",
    "team-roster-live",
    "team-create-commands",
    "team-create-dialog",
    "team-create-live",
    "team-rename-commands",
    "team-rename-dialog",
    "team-rename-live",
    "team-removal-commands",
    "team-removal-dialog",
    "team-removal-live",
    "team-member-add-commands",
    "team-member-add-dialog",
    "team-member-add-live",
    "team-member-remove-commands",
    "team-member-remove-live"
  ]),
  "organization-roles": organizationTargets([
    "organization-roles",
    "dynamic-role-commands",
    "dynamic-role-create-commands",
    "dynamic-role-create-dialog",
    "dynamic-role-delete-commands",
    "dynamic-role-delete-dialog",
    "dynamic-role-delete-live",
    "dynamic-role-edit-commands",
    "dynamic-role-edit-dialog",
    "dynamic-role-edit-live",
    "dynamic-role-live",
    "dynamic-role-permission-labels"
  ]),
  organizations: organizationTargets(["organizations"]),
  "change-organization-logo": organizationTargets([
    "change-organization-logo",
    "logo-upload",
    "logo-view",
    "profile-commands",
    "profile-definition",
    "profile-editor",
    "profile-live",
    "profile-view"
  ]),
  "organization-profile": organizationTargets(["organization-profile"]),
  "invite-member-dialog": organizationTargets([
    "invite-member-dialog",
    "people-commands",
    "people-live",
    "resend-invitation-commands",
    "resend-invitation-live"
  ]),
  "edit-member-roles-dialog": organizationTargets([
    "edit-member-roles-dialog",
    "member-role-commands",
    "member-role-live"
  ]),
  "remove-member-dialog": organizationTargets([
    "remove-member-dialog",
    "member-removal-commands",
    "member-removal-live"
  ]),
  "organization-members": organizationTargets([
    "organization-members",
    "people-roster",
    "people-table-sort",
    "people-table-preferences",
    "people-table-resend",
    "people-state",
    "bulk-cancel-invitations",
    "bulk-remove-members",
    "cancel-invitation",
    "cancel-invitation-commands"
  ]),
  "organization-invitations": organizationTargets([
    "organization-invitations",
    "cancel-invitation-live"
  ]),
  "organization-recipient-shared": organizationTargets([
    "recipient-commands",
    "recipient-live"
  ]),
  "user-invitations": organizationTargets(["user-invitations"]),
  "accept-invitation": organizationTargets(["accept-invitation"]),
  "organization-people": organizationTargets(["organization-people"]),
  "organization-lifecycle-shared": organizationTargets([
    "lifecycle-commands",
    "lifecycle-dialog",
    "lifecycle-live"
  ]),
  "leave-organization-dialog": organizationTargets([
    "leave-organization-dialog"
  ]),
  "delete-organization-dialog": organizationTargets([
    "delete-organization-dialog"
  ]),
  "organization-danger-zone": organizationTargets(["organization-danger-zone"]),
  "organization-plugin": organizationTargets(["organization-plugin", "index"])
} as const

const passwordStrengthMeter = "password-strength-meter"
const meterPath = `auth/${passwordStrengthMeter}.ts`
const meterTarget = `src/components/${meterPath}`

type Item = {
  description?: string
  dependencies?: string[]
  registryDependencies?: string[]
  files: { path: string; target: string; content: string }[]
}

const readItem = async ({
  directory,
  name
}: {
  readonly directory: string
  readonly name: string
}): Promise<Item> =>
  JSON.parse(await readFile(join(directory, `${name}.json`), "utf8")) as Item

async function assertMeter({
  directory,
  example
}: {
  readonly directory: string
  readonly example: string
}) {
  const meter = await readItem({ directory, name: passwordStrengthMeter })
  assert.equal(meter.registryDependencies, undefined)
  assert.deepEqual(meter.files, [
    {
      path: meterPath,
      type: "registry:file",
      target: `~/${meterTarget}`,
      content: await readFile(join(example, meterTarget), "utf8")
    }
  ])
}

const sdkDependencies = [
  "@better-auth-ui/core@1.7.35",
  "@better-auth-ui/effect-ui@^1.7.35"
]

function assertVerifyEmailPrerequisites(item: Item) {
  assert.deepEqual(item.dependencies, [...sdkDependencies, "effect@4.2.0"])
}

async function withRegistryFixture(
  check: (fixture: {
    scratch: string
    example: string
    run: (...args: string[]) => void
    invoke: (...args: string[]) => SpawnSyncReturns<string>
  }) => Promise<void>
) {
  const scratch = await mkdtemp(join(tmpdir(), "effect-ui-registry-test-"))
  const example = join(scratch, "examples", "effectcn-example")
  try {
    await mkdir(join(example, "scripts"), { recursive: true })
    const isolatedBuilder = join(example, "scripts", "build-registry.ts")
    await mkdir(join(example, "node_modules"))
    await mkdir(join(example, "src"))
    await Promise.all([
      copyFile(builder, isolatedBuilder),
      copyFile(
        new URL("../src/organization-route-config.ts", import.meta.url),
        join(example, "src/organization-route-config.ts")
      ),
      symlink(
        dirname(fileURLToPath(import.meta.resolve("effect/package.json"))),
        join(example, "node_modules/effect"),
        "junction"
      ),
      cp(
        new URL("../src/components/", import.meta.url),
        join(example, "src/components"),
        { recursive: true }
      ),
      cp(new URL("../src/ui/", import.meta.url), join(example, "src/ui"), {
        recursive: true
      }),
      cp(new URL("../src/lib/", import.meta.url), join(example, "src/lib"), {
        recursive: true
      }),
      cp(
        new URL("../src/styles/registry/", import.meta.url),
        join(example, "src/styles/registry"),
        { recursive: true }
      )
    ])
    const invoke = (...args: string[]) =>
      spawnSync(process.execPath, [isolatedBuilder, ...args], {
        encoding: "utf8"
      })
    await check({
      scratch,
      example,
      invoke,
      run: (...args) => {
        const result = invoke(...args)
        assert.equal(result.status, 0, result.stderr)
        assert.equal(result.stderr, "")
        assert.equal(result.stdout, "")
      }
    })
  } finally {
    await rm(scratch, { recursive: true })
  }
}

const siweFiles = authTargets(
  "siwe-plugin",
  "sign-in-ethereum",
  "siwe/sign-in-ethereum-button",
  "siwe/wallet-accounts",
  "siwe/wallet-dialog"
)
const oauthProviderFiles = authTargets(
  "oauth-provider-plugin",
  "oauth-provider/consent/card",
  "oauth-provider/consent/contract",
  "oauth-provider/consent/views",
  "oauth-provider/host/client",
  "oauth-provider/host/slots",
  "oauth-provider/management/authorized-applications",
  "oauth-provider/management/client-dialogs",
  "oauth-provider/management/dialog",
  "oauth-provider/management/application-type",
  "oauth-provider/management/index",
  "oauth-provider/management/oauth-clients",
  "oauth-provider/management/presentation"
)
const agentAuthFiles = authTargets(
  "agent-auth-plugin",
  "agent-auth/agent-approval",
  "agent-auth/approval/card",
  "agent-auth/approval-route",
  "agent-auth/agent-authorizations",
  "agent-auth/grants/definition",
  "agent-auth/grants/view"
)
const adminFiles = authTargets(
  "admin-plugin",
  "stop-impersonating",
  "admin/admin",
  "admin/admin-users",
  "admin/definition",
  "admin/view",
  "admin/commands",
  "admin/actions",
  "admin/runtime",
  "admin/action-form",
  "admin/inspector-view",
  "admin/presentation",
  "admin/table-view"
)
const apiKeyFiles = authTargets(
  "api-key-plugin",
  "api-keys",
  "api-keys-empty",
  "organization-api-keys",
  "personal-api-keys/client",
  "personal-api-keys/contract",
  "personal-api-keys/create-and-reveal",
  "personal-api-keys/definition",
  "personal-api-keys/personal-api-keys",
  "personal-api-keys/view",
  "organization-api-keys/client",
  "organization-api-keys/organization-api-keys",
  "organization-api-keys/settings"
)
const deleteUserFiles = authTargets(
  "delete-user-plugin",
  "security-delete-account/danger-zone",
  "security-delete-account/delete-account",
  "security-delete-account/delete-form"
)

const passkeyFiles = authTargets(
  "passkey-plugin",
  "passkey/passkey-button",
  "passkey/button-runtime",
  "security-passkeys/passkeys",
  "security-passkeys/configured-card",
  "security-passkeys/client"
)
const lastLoginFiles = {
  "last-login-method": authTargets("last-login-method-plugin"),
  "last-used-badge": authTargets("last-used-badge")
}

const magicLinkFiles = authTargets(
  "magic-link-plugin",
  "magic-link/magic-link",
  "magic-link/magic-link-sent",
  "magic-link/magic-link-button"
)

const phoneNumberFiles = authTargets(
  "phone-number-plugin",
  "phone-number/international-phone-field",
  "phone-number/phone-number-sign-in",
  "phone-number/forgot-phone-number-password",
  "phone-number/reset-phone-number-password",
  "phone-number/phone-password-continuation",
  "phone-number/change-phone-number",
  "phone-number/change-phone-number-definition",
  "phone-number/change-phone-number-view"
)

const billingFiles = authTargets(
  "billing-plugin",
  "billing/commands",
  "billing/billing-settings"
)

const captchaFiles = authTargets("captcha-plugin")

const dashFiles = authTargets("dash-plugin", "dash/commands", "dash/activity")

const ssoFiles = authTargets(
  "sso-plugin",
  "sso/discovery",
  "sso/email-first-sign-in",
  "sso/providers",
  "sso/organization-sso-providers"
)
const deviceFiles = authTargets(
  "device-authorization-plugin",
  "device-authorization/commands",
  "device-authorization/device-authorization"
)
const anonymousFiles = authTargets(
  "anonymous-plugin",
  "anonymous/anonymous-button"
)

await test("Auth and standalone items build from src alone with exact dependencies and unique targets", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const output = join(scratch, "payloads")
    run("--local", output)
    const read = (name: string) => readItem({ directory: output, name })
    const multiSession = await read("multi-session")
    assert.deepEqual(multiSession.registryDependencies, [
      join(output, "account-settings.json"),
      join(output, "user-button.json")
    ])
    const oauthProvider = await read("oauth-provider")
    assert.ok(
      oauthProvider.files.some(({ target }) =>
        target.endsWith("/auth/oauth-provider-plugin.ts")
      )
    )
    assert.ok(
      oauthProvider.files.some(({ target }) =>
        target.endsWith("/auth/oauth-provider/consent/views.ts")
      )
    )
    const agentAuth = await read("agent-auth")
    for (const entry of [
      "agent-auth-plugin",
      "agent-auth/agent-approval",
      "agent-auth/agent-authorizations"
    ]) {
      assert.ok(
        agentAuth.files.some(({ target }) =>
          target.endsWith(`/auth/${entry}.ts`)
        ),
        entry
      )
    }
    for (const name of [
      "sign-in",
      "button",
      "field",
      "input",
      "checkbox",
      "separator",
      "toaster"
    ]) {
      const { dependencies = [] } = await read(name)
      assert.deepEqual(
        Array.filter(dependencies, (dependency) =>
          /^(?:effect|@effect\/ui(?:-kit)?)@/u.test(dependency)
        ),
        ["effect@4.2.0"],
        name
      )
    }
    assert.deepEqual((await read("auth-view")).registryDependencies, [
      join(output, "sign-in.json")
    ])
    assert.deepEqual(
      Array.map((await read("auth-view")).files, ({ target }) => target),
      ["~/src/components/auth/auth.ts"]
    )
    assert.deepEqual(
      (await read("sign-in")).registryDependencies,
      Array.map(
        [
          "nova",
          "card",
          "button",
          "field",
          "input",
          "checkbox",
          "separator",
          "anonymous",
          "passkey",
          "siwe-shared",
          "last-used-badge",
          "one-tap-shared"
        ],
        (name) => join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map((await read("sign-in")).files, ({ path, target }) => [
        path,
        target
      ]),
      Array.map(signInFiles, (path) => [path, `~/src/components/${path}`])
    )
    assert.deepEqual(
      Array.map((await read("nova")).files, ({ target }) => target),
      ["~/src/styles/registry/tokens.css", "~/src/styles/registry/nova.css"]
    )
    assert.deepEqual(
      Array.map((await read("card")).files, ({ target }) => target),
      ["~/src/components/ui/card.ts"]
    )
    for (const name of ["button", "field", "input", "checkbox", "separator"]) {
      const item = await read(name)
      assert.deepEqual(item.registryDependencies, [join(output, "cn.json")])
      assert.deepEqual(
        Array.map(item.files, ({ target }) => target),
        [`~/src/components/ui/${name}.ts`]
      )
    }
    assert.deepEqual(
      Array.map((await read("cn")).files, ({ target }) => target),
      ["~/src/components/lib/cn.ts"]
    )
    const toaster = await read("toaster")
    assert.deepEqual(toaster.registryDependencies, [
      join(output, "nova.json"),
      join(output, "cn.json")
    ])
    assert.deepEqual(
      Array.map(toaster.files, ({ path, target }) => [path, target]),
      [
        ["ui/toaster.ts", "~/src/components/ui/toaster.ts"],
        ["ui/toast-visual.ts", "~/src/components/ui/toast-visual.ts"]
      ]
    )
    const errorToaster = await read("error-toaster")
    assert.deepEqual(errorToaster.registryDependencies, [
      join(output, "toaster.json")
    ])
    assert.deepEqual(
      Array.map(errorToaster.files, ({ path, target }) => [path, target]),
      [["auth/error-toaster.ts", "~/src/components/auth/error-toaster.ts"]]
    )
    const signOut = await read("sign-out")
    assert.equal(signOut.registryDependencies, undefined)
    assert.deepEqual(
      Array.map(signOut.files, ({ path, target }) => [path, target]),
      [["auth/sign-out.ts", "~/src/components/auth/sign-out.ts"]]
    )
    const authRedirect = await read("auth-redirect")
    assert.equal(authRedirect.registryDependencies, undefined)
    assert.deepEqual(
      Array.map(authRedirect.files, ({ path, target }) => [path, target]),
      [["auth/auth-redirect.ts", "~/src/components/auth/auth-redirect.ts"]]
    )
    const signUp = await read("sign-up")
    assert.deepEqual(
      signUp.registryDependencies,
      Array.map(
        [
          "nova",
          "card",
          "field",
          "input",
          "button",
          passwordStrengthMeter,
          "username-field",
          "anonymous",
          "one-tap-shared"
        ],
        (name) => join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(signUp.files, ({ path, target }) => [path, target]),
      [
        ["auth/sign-up.ts", "~/src/components/auth/sign-up.ts"],
        ...Array.map(signUpRoleFiles, (path) => [
          path,
          `~/src/components/${path}`
        ])
      ]
    )
    const authWithSignUp = await read("auth-with-sign-up")
    assert.deepEqual(
      authWithSignUp.registryDependencies,
      Array.map(["auth-view", "sign-up"], (name) =>
        join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(authWithSignUp.files, ({ path, target }) => [path, target]),
      [
        [
          "auth/auth-with-sign-up.ts",
          "~/src/components/auth/auth-with-sign-up.ts"
        ]
      ]
    )
    const verifyEmailOtp = await read("verify-email-otp")
    assert.deepEqual(
      verifyEmailOtp.registryDependencies,
      Array.map(["nova", "card", "input", "button"], (name) =>
        join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(verifyEmailOtp.files, ({ path, target }) => [path, target]),
      [
        [
          "auth/verify-email-otp.ts",
          "~/src/components/auth/verify-email-otp.ts"
        ]
      ]
    )
    const verificationClosure = new Set<string>()
    async function visitVerificationItem(name: string) {
      if (verificationClosure.has(name)) {
        return
      }

      verificationClosure.add(name)
      for (const dependency of (await read(name)).registryDependencies ?? []) {
        const leaf = dependency.slice(output.length + 1, -".json".length)
        assert.equal(dependency, join(output, `${leaf}.json`))
        await visitVerificationItem(leaf)
      }
    }
    await visitVerificationItem("verify-email-otp")
    assert.deepEqual(Array.sort(verificationClosure, Order.String), [
      "button",
      "card",
      "cn",
      "input",
      "nova",
      "verify-email-otp"
    ])
    const verifyEmail = await read("verify-email")
    assertVerifyEmailPrerequisites(verifyEmail)
    assert.deepEqual(
      verifyEmail.registryDependencies,
      Array.map(["nova", "card", "button"], (name) =>
        join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(verifyEmail.files, ({ path, target }) => [path, target]),
      [["auth/verify-email.ts", "~/src/components/auth/verify-email.ts"]]
    )
    verificationClosure.clear()
    await visitVerificationItem("verify-email")
    assert.deepEqual(Array.sort(verificationClosure, Order.String), [
      "button",
      "card",
      "cn",
      "nova",
      "verify-email"
    ])
    const verifyEmailLink = await read("verify-email-link")
    assert.deepEqual(
      verifyEmailLink.registryDependencies,
      Array.map(["nova", "card", "button"], (name) =>
        join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(verifyEmailLink.files, ({ path, target }) => [path, target]),
      [
        [
          "auth/verify-email-link.ts",
          "~/src/components/auth/verify-email-link.ts"
        ]
      ]
    )
    const recoveryOtp = await read("password-recovery-otp")
    assert.deepEqual(
      recoveryOtp.registryDependencies,
      Array.map(["nova", "card", "field", "input", "button"], (name) =>
        join(output, `${name}.json`)
      )
    )
    assert.deepEqual(
      Array.map(recoveryOtp.files, ({ path, target }) => [path, target]),
      [
        [
          "auth/password-recovery-otp.ts",
          "~/src/components/auth/password-recovery-otp.ts"
        ]
      ]
    )
    const recoveryByLink = [
      [
        "forgot-password",
        ["nova", "card", "field", "input", "button", "reset-link-sent"]
      ],
      ["reset-link-sent", ["nova", "card", "button"]],
      ["reset-password", ["nova", "card", "field", "input", "button"]]
    ] as const
    for (const [name, dependencies] of recoveryByLink) {
      const item = await read(name)
      assert.deepEqual(
        item.registryDependencies,
        Array.map(dependencies, (dependency) =>
          join(output, `${dependency}.json`)
        )
      )
      assert.deepEqual(
        Array.map(item.files, ({ path, target }) => [path, target]),
        [[`auth/${name}.ts`, `~/src/components/auth/${name}.ts`]]
      )
    }
    const userItems = [
      ["user-avatar", ["nova"]],
      ["user-button", ["user-avatar", "user-view"]],
      ["user-view", ["user-avatar"]]
    ] as const
    for (const [name, dependencies] of userItems) {
      const item = await read(name)
      assert.deepEqual(
        item.registryDependencies,
        Array.map(dependencies, (dependency) =>
          join(output, `${dependency}.json`)
        )
      )
      assert.deepEqual(
        Array.map(item.files, ({ path, target }) => [path, target]),
        [[`user/${name}.ts`, `~/src/components/user/${name}.ts`]]
      )
    }
    const settings = await read("account-settings")
    assert.deepEqual(
      settings.registryDependencies,
      Array.map(
        [
          "nova",
          "card",
          "button",
          "input",
          "user-avatar",
          "user-view",
          "user-profile",
          "change-email"
        ],
        (name) => join(output, `${name}.json`)
      )
    )
    const securityDependencies = {
      "security-settings-shared": ["nova", "card", "button"],
      "change-password": ["security-settings-shared", passwordStrengthMeter],
      "linked-accounts": ["security-settings-shared"],
      "active-sessions": ["security-settings-shared"],
      "security-settings": [
        "change-password",
        "linked-accounts",
        "active-sessions",
        "passkey",
        "delete-user"
      ]
    }
    for (const name of Record.keys(securityFiles)) {
      const item = await read(name)
      assert.deepEqual(
        item.registryDependencies,
        Array.map(securityDependencies[name], (dependency) =>
          join(output, `${dependency}.json`)
        ),
        name
      )
      assert.deepEqual(
        Array.map(item.files, ({ path, target }) => [path, target]),
        Array.map(securityFiles[name], ([path, target]) => [
          path,
          `~/${target}`
        ]),
        name
      )
    }
    const organizationDependencies = {
      "organization-presentation": [],
      "organization-shared": ["nova", "organization-presentation"],
      "create-organization-dialog": ["organization-shared", "button", "input"],
      "organization-switcher": [
        "organization-shared",
        "create-organization-dialog",
        "button",
        "user-avatar"
      ],
      "team-switcher": ["nova", "button", "organization-presentation"],
      "organization-roles": ["nova", "button", "input"],
      "organization-teams": ["nova", "button", "input"],
      organizations: [
        "organization-shared",
        "create-organization-dialog",
        "card",
        "button"
      ],
      "change-organization-logo": [
        "organization-shared",
        "card",
        "button",
        "input"
      ],
      "organization-profile": ["change-organization-logo"],
      "invite-member-dialog": [
        "nova",
        "button",
        "input",
        "organization-presentation"
      ],
      "organization-recipient-shared": ["nova", "button", "card"],
      "user-invitations": ["organization-recipient-shared"],
      "accept-invitation": ["organization-recipient-shared", "user-avatar"],
      "edit-member-roles-dialog": ["invite-member-dialog"],
      "remove-member-dialog": ["invite-member-dialog"],
      "organization-members": [
        "edit-member-roles-dialog",
        "remove-member-dialog",
        "leave-organization-dialog",
        "user-avatar"
      ],
      "organization-invitations": ["organization-members"],
      "organization-people": [
        "organization-members",
        "organization-invitations"
      ],
      "organization-lifecycle-shared": [
        "organization-presentation",
        "nova",
        "button",
        "card"
      ],
      "leave-organization-dialog": ["organization-lifecycle-shared"],
      "delete-organization-dialog": ["organization-lifecycle-shared"],
      "organization-danger-zone": [
        "leave-organization-dialog",
        "delete-organization-dialog",
        "separator"
      ],
      "organization-plugin": [
        "organization-switcher",
        "organizations",
        "organization-profile",
        "organization-danger-zone",
        "organization-people",
        "organization-roles",
        "user-invitations",
        "accept-invitation"
      ]
    }
    for (const name of Record.keys(organizationFiles)) {
      const item = await read(name)
      assert.deepEqual(
        item.registryDependencies,
        Array.map(organizationDependencies[name], (dependency) =>
          join(output, `${dependency}.json`)
        ),
        name
      )
      assert.deepEqual(
        Array.map(item.files, ({ path, target }) => [path, target]),
        Array.map(organizationFiles[name], ([path, target]) => [
          path,
          `~/${target}`
        ]),
        name
      )
      assert.deepEqual(
        item.dependencies,
        name === "organization-presentation" ||
          name === "organization-shared" ||
          name === "team-switcher" ||
          name === "organization-roles" ||
          name === "organization-teams" ||
          name === "invite-member-dialog" ||
          name === "organization-recipient-shared" ||
          name === "organization-lifecycle-shared"
          ? ["effect@4.2.0"]
          : undefined
      )
    }
    await assertMeter({ directory: output, example })
    const names = [
      ...Record.keys(emailFiles),
      "email-otp",
      "admin",
      "agent-auth",
      "oauth-provider",
      "api-key",
      "siwe",
      "siwe-shared",
      "passkey",
      "delete-user",
      "magic-link",
      "billing",
      "captcha",
      "dash",
      "sso",
      "device-authorization",
      "one-tap",
      "one-tap-shared",
      "theme",
      "multi-session",
      "account-settings",
      ...Record.keys(standaloneSettingsFiles),
      ...Record.keys(securityFiles),
      "anonymous",
      "phone-number",
      ...Record.keys(lastLoginFiles),
      "username-plugin",
      "username-field",
      ...Record.keys(twoFactorFiles),
      ...Record.keys(organizationFiles),
      passwordStrengthMeter,
      ...Array.map(userItems, ([name]) => name),
      ...Array.map(recoveryByLink, ([name]) => name),
      "password-recovery-otp",
      "verify-email-link",
      "verify-email",
      "verify-email-otp",
      "sign-up",
      "auth-redirect",
      "sign-out",
      "auth-view",
      "auth-with-sign-up",
      "sign-in",
      "error-toaster",
      "toaster",
      "nova",
      "card",
      "button",
      "field",
      "input",
      "checkbox",
      "separator",
      "cn"
    ]
    assert.deepEqual(
      Array.sort(await readdir(output), Order.String),
      pipe(
        names,
        Array.map((name) => `${name}.json`),
        Array.sort(Order.String)
      )
    )
    const sourcePaths = new Map([
      ...Array.map(
        ["button", "field", "input", "checkbox", "separator"],
        (name) => [`src/components/ui/${name}.ts`, `src/ui/${name}.ts`] as const
      ),
      ["src/components/ui/toast-visual.ts", "src/ui/toast.ts"],
      ["src/components/lib/cn.ts", "src/lib/cn.ts"]
    ])

    const targets = new Set<string>()
    for (const name of names) {
      for (const { target, content } of (await read(name)).files) {
        assert.ok(target.startsWith("~/src/"), target)
        assert.ok(!targets.has(target), `Duplicate install target: ${target}`)
        targets.add(target)
        const destination = target.slice(2)
        assert.equal(
          content,
          projectSource(
            await readFile(
              join(example, sourcePaths.get(destination) ?? destination),
              "utf8"
            ),
            destination
          )
        )
      }
    }
    assert.equal(
      targets.size,
      43 + // includes the editable Email OTP registration wrapper
        (await readdir(join(example, "src/components/auth/email-otp"))).length +
        Object.values(emailFiles).flat().length +
        multiSessionFiles.length +
        anonymousFiles.length +
        billingFiles.length +
        captchaFiles.length +
        dashFiles.length +
        ssoFiles.length +
        deviceFiles.length +
        siweFiles.length +
        deleteUserFiles.length +
        passkeyFiles.length +
        adminFiles.length +
        agentAuthFiles.length +
        oauthProviderFiles.length +
        apiKeyFiles.length +
        magicLinkFiles.length +
        phoneNumberFiles.length +
        Object.values(lastLoginFiles).flat().length +
        signInRoleFiles.length +
        settingsFiles.length +
        Object.values(twoFactorFiles).flat().length +
        Array.reduce(
          Object.values(standaloneSettingsFiles),
          0,
          (total, modules) => total + modules.length
        ) +
        Array.reduce(
          Object.values(securityFiles),
          0,
          (total, files) => total + files.length
        ) +
        Array.reduce(
          Object.values(organizationFiles),
          0,
          (total, files) => total + files.length
        )
    )
  })
})

const directFiles = {
  ...emailFiles,
  "account-settings": settingsTargets(settingsFiles),
  "account-settings-shared": settingsTargets(
    standaloneSettingsFiles["account-settings-shared"]
  ),
  "user-profile": settingsTargets(standaloneSettingsFiles["user-profile"]),
  "change-email": settingsTargets(standaloneSettingsFiles["change-email"]),
  settings: settingsTargets(standaloneSettingsFiles.settings),
  ...securityFiles,
  ...twoFactorFiles,
  anonymous: anonymousFiles,
  billing: billingFiles,
  captcha: captchaFiles,
  dash: dashFiles,
  sso: ssoFiles,
  "device-authorization": deviceFiles,
  siwe: [],
  "siwe-shared": siweFiles,
  "delete-user": deleteUserFiles,
  passkey: passkeyFiles,
  admin: adminFiles,
  "agent-auth": agentAuthFiles,
  "oauth-provider": oauthProviderFiles,
  "api-key": apiKeyFiles,
  "magic-link": magicLinkFiles,
  "multi-session": multiSessionFiles,
  "one-tap-shared": authTargets("one-tap"),
  "phone-number": phoneNumberFiles,
  ...lastLoginFiles,
  "username-plugin": authTargets("username-plugin"),
  "username-field": authTargets(
    "username-field",
    "username-field-availability"
  ),
  ...organizationFiles,
  "auth-view": [["auth/auth.ts", "src/components/auth/auth.ts"]],
  "auth-with-sign-up": [
    ["auth/auth-with-sign-up.ts", "src/components/auth/auth-with-sign-up.ts"]
  ],
  "sign-up": [
    ["auth/sign-up.ts", "src/components/auth/sign-up.ts"],
    ...Array.map(
      signUpRoleFiles,
      (path) => [path, `src/components/${path}`] as const
    )
  ],
  "sign-in": Array.map(
    signInFiles,
    (path) => [path, `src/components/${path}`] as const
  ),
  "error-toaster": [
    ["auth/error-toaster.ts", "src/components/auth/error-toaster.ts"]
  ],
  toaster: [["ui/toaster.ts", "src/components/ui/toaster.ts"]],
  "verify-email": [
    ["auth/verify-email.ts", "src/components/auth/verify-email.ts"]
  ],
  "verify-email-otp": [
    ["auth/verify-email-otp.ts", "src/components/auth/verify-email-otp.ts"]
  ]
} as const

async function assertDirectRegistry({
  example,
  directory,
  directAddress,
  leafAddress
}: {
  readonly example: string
  readonly directory: string
  readonly directAddress: (name: string) => string
  readonly leafAddress: (name: string) => string
}) {
  const dependencies = {
    "reset-password-email": [directAddress("email-shared")],
    "email-verification-email": [directAddress("email-shared")],
    "magic-link-email": [directAddress("email-shared")],
    "otp-email": [directAddress("email-shared")],
    "change-email-confirmation-email": [directAddress("email-shared")],
    "delete-account-verification-email": [directAddress("email-shared")],
    "email-changed-email": [directAddress("email-shared")],
    "password-changed-email": [directAddress("email-shared")],
    "new-device-email": [directAddress("email-shared")],
    "organization-invitation-email": [directAddress("email-shared")],
    "email-shared": [],
    "account-settings": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button",
      "@effectcn/input",
      leafAddress("user-avatar"),
      leafAddress("user-view"),
      directAddress("user-profile"),
      directAddress("change-email")
    ],
    "account-settings-shared": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button",
      directAddress("username-field")
    ],
    "user-profile": [
      directAddress("account-settings-shared"),
      leafAddress("user-avatar")
    ],
    "change-email": [directAddress("account-settings-shared")],
    settings: [directAddress("account-settings")],
    "security-settings-shared": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button"
    ],
    "change-password": [
      directAddress("security-settings-shared"),
      leafAddress(passwordStrengthMeter)
    ],
    "linked-accounts": [directAddress("security-settings-shared")],
    "active-sessions": [directAddress("security-settings-shared")],
    "security-settings": [
      directAddress("change-password"),
      directAddress("linked-accounts"),
      directAddress("active-sessions"),
      directAddress("passkey"),
      directAddress("delete-user")
    ],
    anonymous: ["@effectcn/button"],
    billing: [leafAddress("card"), "@effectcn/button"],
    captcha: [directAddress("sign-in")],
    dash: [leafAddress("card"), "@effectcn/button"],
    sso: [directAddress("sign-in")],
    "device-authorization": [leafAddress("card"), "@effectcn/button"],
    "one-tap-shared": [],
    siwe: [directAddress("siwe-shared")],
    "siwe-shared": [leafAddress("card"), "@effectcn/button"],
    admin: [leafAddress("user-button"), "@effectcn/button"],
    "multi-session": [
      directAddress("account-settings"),
      leafAddress("user-button")
    ],
    "agent-auth": [leafAddress("card"), "@effectcn/button"],
    "oauth-provider": [
      directAddress("sign-up"),
      leafAddress("card"),
      "@effectcn/button"
    ],
    "api-key": [leafAddress("card"), "@effectcn/button"],
    "delete-user": [directAddress("security-settings-shared")],
    passkey: [directAddress("security-settings-shared")],
    "magic-link": [
      directAddress("last-used-badge"),
      directAddress("siwe-shared"),
      directAddress("passkey"),
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button",
      "@effectcn/input"
    ],
    "phone-number": [
      directAddress("siwe-shared"),
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button",
      "@effectcn/input",
      leafAddress(passwordStrengthMeter)
    ],
    "last-login-method": [directAddress("sign-in")],
    "last-used-badge": [],
    "username-plugin": [
      directAddress("auth-view"),
      directAddress("username-field")
    ],
    "username-field": [],
    "two-factor-plugin": [
      directAddress("two-factor-settings"),
      directAddress("two-factor-challenge")
    ],
    "two-factor-settings": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button"
    ],
    "two-factor-challenge": [leafAddress("nova")],
    "organization-presentation": [],
    "organization-shared": [
      leafAddress("nova"),
      directAddress("organization-presentation")
    ],
    "create-organization-dialog": [
      directAddress("organization-shared"),
      "@effectcn/button",
      "@effectcn/input"
    ],
    "organization-switcher": [
      directAddress("organization-shared"),
      directAddress("create-organization-dialog"),
      "@effectcn/button",
      leafAddress("user-avatar")
    ],
    "team-switcher": [
      leafAddress("nova"),
      "@effectcn/button",
      directAddress("organization-presentation")
    ],
    "organization-roles": [
      leafAddress("nova"),
      "@effectcn/button",
      "@effectcn/input"
    ],
    "organization-teams": [
      leafAddress("nova"),
      "@effectcn/button",
      "@effectcn/input"
    ],
    organizations: [
      directAddress("organization-shared"),
      directAddress("create-organization-dialog"),
      leafAddress("card"),
      "@effectcn/button"
    ],
    "change-organization-logo": [
      directAddress("organization-shared"),
      leafAddress("card"),
      "@effectcn/button",
      "@effectcn/input"
    ],
    "organization-profile": [directAddress("change-organization-logo")],
    "invite-member-dialog": [
      leafAddress("nova"),
      "@effectcn/button",
      "@effectcn/input",
      directAddress("organization-presentation")
    ],
    "organization-recipient-shared": [
      leafAddress("nova"),
      "@effectcn/button",
      leafAddress("card")
    ],
    "user-invitations": [directAddress("organization-recipient-shared")],
    "accept-invitation": [
      directAddress("organization-recipient-shared"),
      leafAddress("user-avatar")
    ],
    "edit-member-roles-dialog": [directAddress("invite-member-dialog")],
    "remove-member-dialog": [directAddress("invite-member-dialog")],
    "organization-members": [
      directAddress("edit-member-roles-dialog"),
      directAddress("remove-member-dialog"),
      directAddress("leave-organization-dialog"),
      leafAddress("user-avatar")
    ],
    "organization-invitations": [directAddress("organization-members")],
    "organization-people": [
      directAddress("organization-members"),
      directAddress("organization-invitations")
    ],
    "organization-lifecycle-shared": [
      directAddress("organization-presentation"),
      leafAddress("nova"),
      "@effectcn/button",
      leafAddress("card")
    ],
    "leave-organization-dialog": [
      directAddress("organization-lifecycle-shared")
    ],
    "delete-organization-dialog": [
      directAddress("organization-lifecycle-shared")
    ],
    "organization-danger-zone": [
      directAddress("leave-organization-dialog"),
      directAddress("delete-organization-dialog"),
      "@effectcn/separator"
    ],
    "organization-plugin": [
      directAddress("organization-switcher"),
      directAddress("organizations"),
      directAddress("organization-profile"),
      directAddress("organization-danger-zone"),
      directAddress("organization-people"),
      directAddress("organization-roles"),
      directAddress("user-invitations"),
      directAddress("accept-invitation")
    ],
    "auth-view": [directAddress("sign-in")],
    "auth-with-sign-up": [directAddress("auth-view"), directAddress("sign-up")],
    "sign-up": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/field",
      "@effectcn/input",
      "@effectcn/button",
      leafAddress(passwordStrengthMeter),
      directAddress("username-field"),
      directAddress("anonymous"),
      directAddress("one-tap-shared")
    ],
    "sign-in": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button",
      "@effectcn/field",
      "@effectcn/input",
      "@effectcn/checkbox",
      "@effectcn/separator",
      directAddress("anonymous"),
      directAddress("passkey"),
      directAddress("siwe-shared"),
      directAddress("last-used-badge"),
      directAddress("one-tap-shared")
    ],
    "error-toaster": [directAddress("toaster")],
    toaster: [leafAddress("nova"), "@effectcn/toast"],
    "verify-email": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/button"
    ],
    "verify-email-otp": [
      leafAddress("nova"),
      leafAddress("card"),
      "@effectcn/input",
      "@effectcn/button"
    ]
  }
  for (const name of Record.keys(directFiles)) {
    const item = await readItem({ directory, name })
    if (name === "sso")
      assert.deepEqual(item.dependencies, [
        "@better-auth/sso@1.7.30",
        "@tanstack/query-core@5.101.4",
        "better-auth@1.7.30",
        "effect@4.2.0",
        ...sdkDependencies
      ])
    if (name === "siwe") assert.deepEqual(item.dependencies, ["viem@2.38.6"])
    if (name === "api-key")
      assert.deepEqual(item.dependencies, [
        "@better-auth/api-key@1.7.30",
        "better-auth@1.7.30",
        "effect@4.2.0",
        "@better-auth-ui/core@1.7.35"
      ])
    if (name === "passkey")
      assert.deepEqual(item.dependencies, [
        "@better-auth/passkey@1.7.30",
        "better-auth@1.7.30",
        "effect@4.2.0",
        ...sdkDependencies
      ])
    if (name === "two-factor-settings")
      assert.ok(item.dependencies?.includes("uqr@0.1.3"))
    if (name === "two-factor-challenge")
      assert.ok(item.dependencies?.includes("better-auth@1.7.30"))
    if (name === "verify-email") assertVerifyEmailPrerequisites(item)
    assert.deepEqual(item.registryDependencies, dependencies[name])
    assert.deepEqual(
      item.files,
      await Promise.all(
        Array.map(directFiles[name], async ([path, source]) => ({
          path,
          type: "registry:file",
          target: `~/${source}`,
          content: await readFile(join(example, source), "utf8")
        }))
      )
    )
  }
}

await test("the hosted EffectCN graph is additive and uses unprojected app sources", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    run()
    const root = join(scratch, "apps/docs/public/r")
    const directory = join(root, "styles/effectcn")
    assert.deepEqual(Array.sort(await readdir(root), Order.String), [
      "effect-cn",
      "effect-ui-kit",
      "effectcn",
      "styles"
    ])
    assert.deepEqual(
      Array.sort(await readdir(join(root, "styles")), Order.String),
      ["effect-ui-kit", "effectcn"]
    )

    await assertDirectRegistry({
      example,
      directory,
      directAddress: (name) =>
        `https://better-auth-ui.com/r/styles/effectcn/${name}.json`,
      leafAddress: (name) =>
        `https://better-auth-ui.com/r/effectcn/${name}.json`
    })
    assert.deepEqual(
      Array.sort(await readdir(directory), Order.String),
      pipe(
        Record.keys(directFiles),
        Array.map((name) => `${name}.json`),
        Array.sort(Order.String)
      )
    )
    for (const namespace of [false, true]) {
      const canonical = join(root, "effect-cn", namespace ? "namespace" : "")
      const shared = await readItem({
        directory: canonical,
        name: "siwe-shared"
      })
      assert.deepEqual(
        shared.registryDependencies,
        ["card", "button"].map((name) =>
          namespace
            ? `@better-auth-ui/${name}`
            : `https://better-auth-ui.com/r/effect-cn/${name}.json`
        )
      )
      assert.deepEqual(
        shared.files.map(({ target }) => target),
        siweFiles.map(([, source]) => `~/${source}`)
      )
      const item = await readItem({
        directory: canonical,
        name: "magic-link"
      })
      assert.deepEqual(
        item.files.map((file) => [file.path, file.target]),
        magicLinkFiles.map(([path, target]) => [path, `~/${target}`])
      )
      assert.deepEqual(item.dependencies, [
        "uqr@0.1.3",
        "effect@4.2.0",
        ...sdkDependencies
      ])
      assert.deepEqual(
        item.registryDependencies,
        [
          "last-used-badge",
          "siwe-shared",
          "passkey",
          "nova",
          "card",
          "button",
          "input"
        ].map((name) =>
          namespace
            ? `@better-auth-ui/${name}`
            : `https://better-auth-ui.com/r/effect-cn/${name}.json`
        )
      )
    }
    const legacy = join(root, "effect-ui-kit")
    const legacyStyle = join(root, "styles/effect-ui-kit")
    const verifyEmail = await readItem({
      directory: legacy,
      name: "verify-email"
    })
    assertVerifyEmailPrerequisites(verifyEmail)
    assert.deepEqual(
      verifyEmail.registryDependencies,
      Array.map(["nova", "card", "button"], kitLeafAddress)
    )
    const legacyEntries = await readdir(legacy, { withFileTypes: true })
    const names = Array.sort(
      legacyEntries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name),
      Order.String
    )
    assert.equal(
      names.length,
      51 +
        Record.keys(lastLoginFiles).length +
        Record.keys(emailFiles).length +
        Record.keys(twoFactorFiles).length +
        Record.keys(standaloneSettingsFiles).length +
        Record.keys(securityFiles).length +
        Record.keys(organizationFiles).length
    )
    await assertMeter({ directory: legacy, example })
    assert.deepEqual(
      Array.sort(await readdir(legacyStyle), Order.String),
      names
    )
    for (const name of names) {
      assert.deepEqual(
        await readFile(join(legacyStyle, name)),
        await readFile(join(legacy, name))
      )
    }
    for (const name of ["nova", "card"]) {
      assert.equal(
        (await readItem({ directory: legacy, name })).registryDependencies,
        undefined
      )
    }
  })
})

await test("local EffectCN generation includes only direct items and reusable local leaves", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const output = join(scratch, "direct")
    const legacy = join(scratch, "legacy")
    run("--local", output, "--effectcn")
    run("--local", legacy)
    assert.deepEqual(Array.sort(await readdir(scratch), Order.String), [
      "direct",
      "examples",
      "legacy"
    ])
    const address = (name: string) => join(output, `${name}.json`)
    await assertDirectRegistry({
      example,
      directory: output,
      directAddress: address,
      leafAddress: address
    })
    assert.deepEqual(
      Array.sort(await readdir(output), Order.String),
      pipe(
        [
          ...Record.keys(directFiles),
          "nova",
          "card",
          "user-button",
          "user-avatar",
          "user-view",
          passwordStrengthMeter
        ],
        Array.map((name) => `${name}.json`),
        Array.sort(Order.String)
      )
    )
    await assertMeter({ directory: output, example })
    for (const name of ["nova", "card", passwordStrengthMeter]) {
      assert.deepEqual(
        await readFile(address(name)),
        await readFile(join(legacy, `${name}.json`))
      )
    }
    for (const [name, dependency] of [
      ["user-avatar", "nova"],
      ["user-view", "user-avatar"]
    ] as const) {
      const projected = await readItem({ directory: output, name })
      const original = await readItem({ directory: legacy, name })
      assert.deepEqual(projected, {
        ...original,
        registryDependencies: [address(dependency)]
      })
    }
  })
})

async function assertInstalledImports(consumer: string, file: string) {
  const resolve = createRequire(file).resolve
  const source = await readFile(file, "utf8")
  for (const [, specifier] of source.matchAll(
    /\bfrom "((?:\.\.?\/|#ui\/)[\w/-]+)"/gu
  )) {
    assert.ok(specifier)
    const resolved = resolve(
      specifier.startsWith("#") ? specifier : `${specifier}.ts`
    )
    assert.ok(resolved.startsWith(`${consumer}/src/`))
  }
}

await test("both local registry modes put Sign In and its role modules at resolvable install paths", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const primitives = ["button", "field", "input", "checkbox", "separator"]
    for (const mode of ["standard", "direct"] as const) {
      const directory = join(scratch, `${mode}-registry`)
      const consumer = join(scratch, `${mode}-consumer`)
      run("--local", directory, ...(mode === "direct" ? ["--effectcn"] : []))

      const installItems =
        mode === "standard"
          ? [
              "sign-in",
              "one-tap-shared",
              "siwe-shared",
              "passkey",
              "anonymous",
              "nova",
              "card",
              "cn",
              ...primitives
            ]
          : [
              "sign-in",
              "one-tap-shared",
              "siwe-shared",
              "passkey",
              "anonymous",
              "nova",
              "card"
            ]
      for (const name of [...installItems, "last-used-badge"]) {
        const { files } = await readItem({ directory, name })
        for (const { target, content } of files) {
          assert.match(target, /^~\/src\/[\w/-]+\.(?:ts|css)$/u)
          const file = join(consumer, target.slice(2))
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, content)
        }
      }

      if (mode === "direct") {
        await mkdir(join(consumer, "src/ui"))
        for (const name of primitives) {
          const path = `src/ui/${name}.ts`
          await copyFile(join(example, path), join(consumer, path))
        }
        await writeFile(
          join(consumer, "package.json"),
          JSON.stringify({ imports: { "#ui/*": "./src/ui/*.ts" } })
        )
      }

      const roles = join(example, "src/components/auth/sign-in")
      assert.deepEqual(
        Array.sort(await readdir(roles), Order.String),
        pipe(
          signInRoleFiles,
          Array.map((path) => path.slice("auth/sign-in/".length)),
          Array.sort(Order.String)
        )
      )
      for (const path of ["auth/sign-in.ts", ...signInRoleFiles]) {
        await assertInstalledImports(
          consumer,
          join(consumer, "src/components", path)
        )
      }
      const stylesheet = "src/components/auth/sign-in.css"
      assert.equal(
        await readFile(join(consumer, stylesheet), "utf8"),
        await readFile(join(example, stylesheet), "utf8")
      )
    }
  })
})

await test("both local registry modes put Sign Up and its role modules at resolvable install paths", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    for (const mode of ["standard", "direct"] as const) {
      const directory = join(scratch, `${mode}-registry`)
      const consumer = join(scratch, `${mode}-consumer`)
      run("--local", directory, ...(mode === "direct" ? ["--effectcn"] : []))

      const installItems =
        mode === "standard"
          ? [
              "sign-up",
              "one-tap-shared",
              "anonymous",
              "username-field",
              passwordStrengthMeter,
              "card",
              "field",
              "input",
              "button"
            ]
          : [
              "sign-up",
              "one-tap-shared",
              "anonymous",
              "username-field",
              passwordStrengthMeter,
              "card"
            ]
      for (const name of installItems) {
        const { files } = await readItem({ directory, name })
        for (const { target, content } of files) {
          assert.match(target, /^~\/src\/[\w/-]+\.ts$/u)
          const file = join(consumer, target.slice(2))
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, content)
        }
      }

      if (mode === "direct") {
        // Seed the external EffectCN primitives from the local fixture.
        await mkdir(join(consumer, "src/ui"))
        for (const name of ["field", "input", "button"]) {
          const path = `src/ui/${name}.ts`
          await copyFile(join(example, path), join(consumer, path))
        }
        await writeFile(
          join(consumer, "package.json"),
          JSON.stringify({ imports: { "#ui/*": "./src/ui/*.ts" } })
        )
      }

      for (const path of ["auth/sign-up.ts", meterPath, ...signUpRoleFiles]) {
        await assertInstalledImports(
          consumer,
          join(consumer, "src/components", path)
        )
      }
    }
  })
})

await test("Account Settings installs in both local registry modes with resolvable UI imports", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    for (const mode of ["standard", "direct"] as const) {
      const directory = join(scratch, `${mode}-registry`)
      const consumer = join(scratch, `${mode}-consumer`)
      run("--local", directory, ...(mode === "direct" ? ["--effectcn"] : []))

      const installed = new Set<string>()
      const install = async (name: string) => {
        if (installed.has(name)) {
          return
        }
        installed.add(name)
        const item = await readItem({ directory, name })
        for (const dependency of item.registryDependencies ?? []) {
          if (dependency.startsWith("@effectcn/")) {
            const primitive = dependency.slice("@effectcn/".length)
            const source = `src/ui/${primitive}.ts`
            await mkdir(join(consumer, "src/ui"), { recursive: true })
            await copyFile(join(example, source), join(consumer, source))
          } else {
            assert.ok(dependency.startsWith(`${directory}/`), dependency)
            await install(
              dependency.slice(directory.length + 1, -".json".length)
            )
          }
        }
        for (const { target, content } of item.files) {
          assert.match(target, /^~\/src\/[\w/-]+\.(?:ts|css)$/u)
          const file = join(consumer, target.slice(2))
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, content)
        }
      }

      await install("account-settings")
      if (mode === "direct") {
        await writeFile(
          join(consumer, "package.json"),
          JSON.stringify({ imports: { "#ui/*": "./src/ui/*.ts" } })
        )
      }

      const item = await readItem({ directory, name: "account-settings" })
      for (const name of ["account-settings", "theme-preview"]) {
        assert.ok(
          item.files.some(
            ({ target }) =>
              target === `~/src/components/auth/settings/${name}.ts`
          ),
          `${mode} install must include ${name}`
        )
      }
      for (const { target } of item.files) {
        if (target.endsWith(".ts")) {
          await assertInstalledImports(
            consumer,
            join(consumer, target.slice(2))
          )
        }
      }
    }
  })
})

async function installRegistryClosure({
  scratch,
  example,
  registry,
  item,
  consumer
}: {
  readonly scratch: string
  readonly example: string
  readonly registry: string
  readonly item: string
  readonly consumer: string
}) {
  const hosted = join(scratch, "apps/docs/public/r")
  const hostedDirect = join(hosted, "styles/effectcn")
  const hostedCanonical = join(hosted, "effectcn")
  await mkdir(consumer)
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({
      type: "module",
      imports: { "#ui/*": "./src/ui/*.ts", "#lib/*": "./src/lib/*.ts" }
    })
  )
  await symlink(
    fileURLToPath(new URL("../../../node_modules/", import.meta.url)),
    join(consumer, "node_modules"),
    "junction"
  )
  const installed = new Set<string>()
  const targets = new Set<string>()
  const install = async (directory: string, name: string) => {
    const address = join(directory, `${name}.json`)
    if (installed.has(address)) return
    installed.add(address)
    const payload = await readItem({ directory, name })
    for (const dependency of payload.registryDependencies ?? []) {
      if (dependency.startsWith("@effectcn/")) {
        const primitive = dependency.slice("@effectcn/".length)
        const target = `src/ui/${primitive}.ts`
        await mkdir(join(consumer, "src/ui"), { recursive: true })
        await copyFile(join(example, target), join(consumer, target))
        await mkdir(join(consumer, "src/lib"), { recursive: true })
        await copyFile(
          join(example, "src/lib/cn.ts"),
          join(consumer, "src/lib/cn.ts")
        )
      } else {
        const resolved = dependency
          .replace(
            "https://better-auth-ui.com/r/styles/effectcn/",
            `${hostedDirect}/`
          )
          .replace(
            "https://better-auth-ui.com/r/effectcn/",
            `${hostedCanonical}/`
          )
          .replace(
            "https://better-auth-ui.com/r/effect-ui-kit/",
            `${hosted}/effect-ui-kit/`
          )
          .replace(
            "https://better-auth-ui.com/r/effect-cn/",
            `${hosted}/effect-cn/`
          )
        assert.ok(resolved.startsWith(`${scratch}/`), dependency)
        await install(
          dirname(resolved),
          resolved.slice(dirname(resolved).length + 1, -".json".length)
        )
      }
    }
    for (const { target, content } of payload.files) {
      assert.match(target, /^~\/src\/[\w/-]+\.(?:ts|css)$/u)
      const relative = target.slice(2)
      assert.ok(!targets.has(relative), `Duplicate installed target: ${target}`)
      targets.add(relative)
      const file = join(consumer, relative)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, content)
    }
  }

  await install(registry, item)
  for (const target of targets) {
    if (target.endsWith(".ts")) {
      await assertInstalledImports(consumer, join(consumer, target))
    }
  }
  return targets
}

await test("standalone settings entries install with isolated module closures in every projection", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const legacy = join(scratch, "local-legacy")
    const direct = join(scratch, "local-direct")
    run("--local", legacy)
    run("--local", direct, "--effectcn")
    run()
    const hosted = join(scratch, "apps/docs/public/r")
    const hostedLegacy = join(hosted, "effect-ui-kit")
    const hostedDirect = join(hosted, "styles/effectcn")

    for (const [mode, registry] of [
      ["local-legacy", legacy],
      ["local-direct", direct],
      ["hosted-canonical", join(hosted, "effectcn")],
      ["hosted-legacy", hostedLegacy],
      ["hosted-style", join(hosted, "styles/effect-ui-kit")],
      ["hosted-direct", hostedDirect]
    ] as const) {
      for (const [item, module, component, props, excluded] of [
        [
          "user-profile",
          "user-profile",
          "UserProfile",
          '{ className: "profile-card", profile: { name: false } }',
          [
            "account-settings",
            "appearance",
            "manage-accounts",
            "change-email",
            "change-email-component",
            "settings",
            "update",
            "view"
          ]
        ],
        [
          "change-email",
          "change-email-component",
          "ChangeEmail",
          '{ className: "email-card" }',
          [
            "account-settings",
            "appearance",
            "manage-accounts",
            "profile",
            "user-profile",
            "settings",
            "update",
            "view"
          ]
        ],
        [
          "settings",
          "settings",
          "Settings",
          '{ theme: "system", accountHref: "/settings/account", hideNav: true }',
          []
        ]
      ] as const) {
        const consumer = join(scratch, `${mode}-${item}`)
        const targets = await installRegistryClosure({
          scratch,
          example,
          registry,
          item,
          consumer
        })
        for (const name of excluded) {
          assert.ok(
            !targets.has(`src/components/auth/settings/${name}.ts`),
            `${item} installed unrelated module ${name}`
          )
        }
        const snippet = join(consumer, "usage.ts")
        await writeFile(
          snippet,
          `import { ${component}, type ${component}Props } from "./src/components/auth/settings/${module}"
import { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Effect } from "effect"
const props: ${component}Props = ${props}
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const scene = yield* HtmlScene.make(${component}, props)
  scene.resolve(ReadAccountSettings, {
    _tag: "Loaded",
    profile: { name: "Example", username: "example", email: "profile@example.test", image: null, emailVerified: true },
    sessions: []
  })
  const profile = scene.expect(HtmlLocator.role("form", { name: "User profile" }))
  const email = scene.expect(HtmlLocator.role("form", { name: "Change email" }))
  ${component === "ChangeEmail" ? "profile.toBeAbsent()" : "profile.toExist()"}
  ${component === "UserProfile" ? "email.toBeAbsent()" : "email.toExist()"}
  scene.expect(HtmlLocator.role("navigation")).toBeAbsent()
})))
`
        )
        const result = spawnSync("bun", ["--no-env-file", snippet], {
          cwd: consumer,
          encoding: "utf8"
        })
        assert.equal(
          result.status,
          0,
          `${mode}/${item}: ${result.error ?? result.stderr}`
        )
        assert.equal(result.stdout, "")
        assert.equal(result.stderr, "")
      }
    }
  })
})

await test("organization entries install only their own module closures", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const legacy = join(scratch, "local-legacy")
    const direct = join(scratch, "local-direct")
    run("--local", legacy)
    run("--local", direct, "--effectcn")
    run()
    const hosted = join(scratch, "apps/docs/public/r")
    for (const [mode, registry] of [
      ["local-legacy", legacy],
      ["local-direct", direct],
      ["hosted-canonical", join(hosted, "effectcn")],
      ["hosted-legacy", join(hosted, "effect-ui-kit")],
      ["hosted-style", join(hosted, "styles/effect-ui-kit")],
      ["hosted-direct", join(hosted, "styles/effectcn")]
    ] as const) {
      for (const [item, component, children] of [
        ["create-organization-dialog", "CreateOrganizationDialog", []],
        [
          "organization-switcher",
          "OrganizationSwitcher",
          ["create-organization-dialog"]
        ],
        ["organizations", "Organizations", ["create-organization-dialog"]],
        ["change-organization-logo", "ChangeOrganizationLogo", []],
        [
          "organization-profile",
          "OrganizationProfile",
          ["change-organization-logo"]
        ]
      ] as const) {
        const consumer = join(scratch, `${mode}-${item}`)
        const targets = await installRegistryClosure({
          scratch,
          example,
          registry,
          item,
          consumer
        })
        const prefix = "src/components/auth/"
        const profile =
          item === "organization-profile" || item === "change-organization-logo"
        assert.deepEqual(
          Array.sort(
            Array.filter(
              [...targets],
              (target) =>
                target.startsWith(prefix) ||
                target === "src/organization-route-config.ts"
            ),
            Order.String
          ),
          Array.sort(
            Array.flatMap(
              [
                "organization-shared",
                "organization-presentation",
                item,
                ...children
              ] as const,
              (name) =>
                Array.map(organizationFiles[name], ([, target]) => target)
            ),
            Order.String
          )
        )
        const snippet = join(consumer, "usage.ts")
        const rendersMembership =
          item === "organizations" || item === "organization-switcher"
        const memberTarget =
          item === "organizations"
            ? '"link", { name: "Manage Legacy org" }'
            : '"button", { name: "Switch organization: Legacy org" }'
        await writeFile(
          snippet,
          `import assert from "node:assert/strict"
import { ${component} } from "./src/components/auth/organization/${item}"
import { ${profile ? "organizationProfileLayer" : "organizationViewLayer"} as layer } from "./src/components/auth/organization/${profile ? "profile-live" : "live"}"
assert.equal(typeof ${component}, "function")
assert.equal(typeof layer, "function")
${
  rendersMembership
    ? `
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const scene = yield* HtmlScene.make(${component}, {
    snapshot: { organizations: [{ id: "legacy", name: "Legacy org", slug: "legacy-org" }], activeOrganizationId: "legacy" }
  })
  scene.expect(HtmlLocator.role(${memberTarget})).toExist()
  scene.expect(HtmlLocator.role("img")).toBeAbsent()
})))
`
    : ""
}
`
        )
        const result = spawnSync("bun", ["--no-env-file", snippet], {
          cwd: consumer,
          encoding: "utf8"
        })
        assert.equal(
          result.status,
          0,
          `${mode}/${item}: ${result.error ?? result.stderr}`
        )
        assert.equal(result.stdout, "")
        assert.equal(result.stderr, "")
      }
    }
  })
})

await test("organization people controls install and render in every projection", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const legacy = join(scratch, "local-legacy")
    const direct = join(scratch, "local-direct")
    run("--local", legacy)
    run("--local", direct, "--effectcn")
    run()
    const hosted = join(scratch, "apps/docs/public/r")
    for (const [mode, registry] of [
      ["local-legacy", legacy],
      ["local-direct", direct],
      ["hosted-canonical", join(hosted, "effectcn")],
      ["hosted-legacy", join(hosted, "effect-ui-kit")],
      ["hosted-style", join(hosted, "styles/effect-ui-kit")],
      ["hosted-direct", join(hosted, "styles/effectcn")]
    ] as const) {
      for (const [item, component, renders, dependencies] of [
        [
          "organization-people",
          "OrganizationPeople",
          ["Members", "Invitations"],
          [
            "organization-members",
            "organization-invitations",
            "invite-member-dialog",
            "edit-member-roles-dialog",
            "remove-member-dialog",
            "leave-organization-dialog",
            "organization-lifecycle-shared"
          ]
        ],
        [
          "organization-members",
          "OrganizationMembers",
          ["Members"],
          [
            "invite-member-dialog",
            "edit-member-roles-dialog",
            "remove-member-dialog",
            "leave-organization-dialog",
            "organization-lifecycle-shared"
          ]
        ],
        [
          "organization-invitations",
          "OrganizationInvitations",
          ["Invitations"],
          [
            "organization-members",
            "invite-member-dialog",
            "edit-member-roles-dialog",
            "remove-member-dialog",
            "leave-organization-dialog",
            "organization-lifecycle-shared"
          ]
        ],
        ["invite-member-dialog", "InviteMemberDialog", [], []]
      ] as const) {
        const consumer = join(scratch, `${mode}-${item}`)
        const targets = await installRegistryClosure({
          scratch,
          example,
          registry,
          item,
          consumer
        })
        assert.deepEqual(
          Array.sort(
            Array.filter([...targets], (target) =>
              target.startsWith("src/components/auth/")
            ),
            Order.String
          ),
          Array.sort(
            Array.flatMap(
              [item, ...dependencies, "organization-presentation"] as const,
              (name) =>
                Array.map(organizationFiles[name], ([, target]) => target)
            ),
            Order.String
          ),
          `${mode}/${item}`
        )
        assert.equal(
          targets.has("src/components/user/user-avatar.ts"),
          item !== "invite-member-dialog",
          `${mode}/${item}: member avatar dependency`
        )
        const snippet = join(consumer, "usage.ts")
        await writeFile(
          snippet,
          `import assert from "node:assert/strict"
import { Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { ${component}, type ${component}Props } from "./src/components/auth/organization/${item}"
import { PeopleResult, organizationPeopleCommandsLayer } from "./src/components/auth/organization/people-commands"
import { organizationPeopleLayer } from "./src/components/auth/organization/people-live"
assert.ok(Layer.isLayer(organizationPeopleLayer()))
import { ResendOrganizationInvitation, ResendResult } from "./src/components/auth/organization/resend-invitation-commands"
const resendTarget = { organizationId: "opened", invitationId: "pending" }
const renewed = { ...resendTarget, action: "resend", delivery: "not-confirmed" } as const
let dispatched = 0
globalThis.fetch = async (url, options) => {
  assert.equal(url, "/api/auth/organization-settings/people/opened/resend-invitation")
  assert.equal(options?.body, JSON.stringify({ invitationId: "pending" }))
  dispatched++
  return Response.json(renewed)
}
assert.deepEqual(await Effect.runPromise(ResendOrganizationInvitation.make(resendTarget).effect.pipe(Effect.provide(organizationPeopleLayer()))), ResendResult.Confirmed({ receipt: renewed }))
assert.equal(dispatched, 1)
const props: ${component}Props = { organizationId: "opened" }
const commands = organizationPeopleCommandsLayer({
  read: ({ organizationId }) => {
    assert.equal(organizationId, props.organizationId)
    return Effect.succeed(PeopleResult.Loaded({
      snapshot: Redacted.make({ organizationId, members: [], invitations: [], canInvite: false })
    }))
  },
  invite: () => Effect.die("Unexpected invitation during mount")
})
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const play = yield* HtmlPlay.make(${component}, props)
  const tables = ${JSON.stringify(renders)}
  if (tables.length) {
    for (const name of tables) yield* play.expect(HtmlLocator.role("table", { name })).toExist()
    yield* play.expect(HtmlLocator.role("button", { name: "Invite member" })).toBeAbsent()
  } else {
    yield* play.expect(HtmlLocator.role("button", { name: "Invite member" })).toExist()
  }
})).pipe(Effect.provide(Layer.merge(TestHost.layer(), commands))))
${
  item === "invite-member-dialog"
    ? `
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { CreateOrganizationInvitation, InvitationResult } from "./src/components/auth/organization/people-commands"
import { InviteMemberDialogEvent } from "./src/components/auth/organization/invite-member-dialog"
const inviteButton = HtmlLocator.role("button", { name: "Invite member", exact: true })
const address = "new-member@example.test"
const email = HtmlLocator.label("Email", { exact: true })
const form = HtmlLocator.role("form", { name: "Invite member" })
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const assignableRoles = ["member", "admin"] as const
  const fixed = yield* HtmlScene.make(InviteMemberDialog, props)
  fixed.click(inviteButton).type(email, address).submit(form).expectExact(
    CreateOrganizationInvitation.make({ ...props, email: Redacted.make(address) })
  ).resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
  const roles = { member: "Colaborador" }
  const single = yield* HtmlScene.make(InviteMemberDialog, { ...props, assignableRoles, roles })
  single.click(inviteButton).expect(Locator.text("Colaborador")).toExist().type(email, address).submit(form).expectExact(
    CreateOrganizationInvitation.make({ ...props, email: Redacted.make(address), selectedRole: "member" })
  ).resolve(CreateOrganizationInvitation, InvitationResult.Forbidden())
  const multiple = yield* HtmlScene.make(InviteMemberDialog, { ...props, assignableRoles, roles, allowMultipleRoles: true })
  const receipt = Redacted.make({
    ...props,
    invitation: { id: "confirmed", email: address, role: "member,admin", status: "pending", createdAt: "2026-03-12T10:00:00Z" }
  })
  multiple.click(inviteButton).type(email, address)
    .childEmit(Menu, "invitation-role-menu", MenuEvents.RequestedOpen({ reason: "list-navigation", triggerId: null }))
    .childEmit(Menu, "invitation-role-menu", MenuEvents.Picked({ value: "admin" }))
    .expect(HtmlLocator.role("menuitemcheckbox", { name: "admin", exact: true })).toHaveAttribute("aria-checked", "true")
    .expect(HtmlLocator.role("button", { name: "Role: Colaborador, admin", exact: true })).toHaveText("Colaborador, admin")
    .submit(form)
    .expectExact(CreateOrganizationInvitation.make({ ...props, email: Redacted.make(address), selectedRoles: ["member", "admin"] }))
    .resolve(CreateOrganizationInvitation, InvitationResult.Created({ receipt }))
    .emitted(InviteMemberDialogEvent.InvitationCreated({ receipt }))
    .expect(form).toBeAbsent()
})))
`
    : ""
}
`
        )
        const result = spawnSync("bun", ["--no-env-file", snippet], {
          cwd: consumer,
          encoding: "utf8",
          timeout: 10_000
        })
        assert.equal(
          result.status,
          0,
          `${mode}/${item}: ${result.error ?? result.stderr}`
        )
        assert.equal(result.stdout, "")
        assert.equal(result.stderr, "")
      }
    }
  })
})

await test("the canonical registry contains the complete, acyclic install graph and editable Theme", async () => {
  await withRegistryFixture(async ({ scratch, run }) => {
    run()
    const root = join(scratch, "apps/docs/public/r")
    const directory = join(root, "effectcn")
    const names = await readdir(join(directory, "namespace"))
    assert.deepEqual(
      names.toSorted(),
      (await readdir(join(root, "effect-ui-kit/namespace"))).toSorted()
    )
    for (const alias of ["effect-cn", "effect-ui-kit"]) {
      const previous = join(root, alias)
      assert.deepEqual(
        (await readdir(previous)).toSorted(),
        (await readdir(directory)).toSorted()
      )
      assert.deepEqual(
        (await readdir(join(previous, "namespace"))).toSorted(),
        names.toSorted()
      )
      for (const file of names) {
        const canonical = await readFile(join(directory, file), "utf8")
        assert.equal(
          await readFile(join(previous, file), "utf8"),
          canonical.replaceAll(
            "https://better-auth-ui.com/r/effectcn/",
            `https://better-auth-ui.com/r/${alias}/`
          ),
          file
        )
        assert.deepEqual(
          await readFile(join(previous, "namespace", file)),
          await readFile(join(directory, "namespace", file)),
          file
        )
      }
    }
    const done = new Set<string>()
    const active = new Set<string>()
    async function visit(name: string) {
      if (done.has(name)) return
      assert.ok(!active.has(name), `Registry dependency cycle at ${name}`)
      active.add(name)
      const item = await readItem({ directory, name })
      for (const address of item.registryDependencies ?? []) {
        const match =
          /^https:\/\/better-auth-ui\.com\/r\/effectcn\/([\w-]+)\.json$/u.exec(
            address
          )
        assert.ok(match?.[1], address)
        await visit(match[1])
      }
      active.delete(name)
      done.add(name)
    }
    for (const name of [
      "password-recovery-otp",
      "verify-email-otp",
      "change-email"
    ]) {
      assert.ok(names.includes(`${name}.json`), name)
    }
    for (const file of names) await visit(file.slice(0, -5))
    const shared = await readItem({ directory, name: "one-tap-shared" })
    assert.deepEqual(shared.dependencies, ["effect@4.2.0", ...sdkDependencies])
    assert.deepEqual(
      shared.files.map(({ target }) => target),
      ["~/src/components/auth/one-tap.ts"]
    )
    const oneTap = await readItem({ directory, name: "one-tap" })
    assert.deepEqual(oneTap.files, [])
    assert.deepEqual(oneTap.registryDependencies, [
      "https://better-auth-ui.com/r/effectcn/sign-in.json",
      "https://better-auth-ui.com/r/effectcn/sign-up.json"
    ])
    const emailOtp = await readItem({ directory, name: "email-otp" })
    assert.deepEqual(emailOtp.registryDependencies, [
      "https://better-auth-ui.com/r/effectcn/siwe-shared.json",
      "https://better-auth-ui.com/r/effectcn/account-settings.json",
      "https://better-auth-ui.com/r/effectcn/password-strength-meter.json",
      "https://better-auth-ui.com/r/effectcn/security-settings-shared.json",
      "https://better-auth-ui.com/r/effectcn/verify-email-otp.json",
      "https://better-auth-ui.com/r/effectcn/sign-up.json"
    ])
    const source = new URL("../src/components/auth/email-otp/", import.meta.url)
    assert.deepEqual(
      emailOtp.files.map(({ target }) => target).toSorted(),
      [
        "~/src/components/auth/email-otp-plugin.ts",
        ...(await readdir(source)).map(
          (file) => `~/src/components/auth/email-otp/${file}`
        )
      ].toSorted()
    )
    const multiSession = await readItem({ directory, name: "multi-session" })
    assert.deepEqual(multiSession.registryDependencies, [
      "https://better-auth-ui.com/r/effectcn/account-settings.json",
      "https://better-auth-ui.com/r/effectcn/user-button.json"
    ])
    assert.deepEqual(
      Array.map(multiSession.files, ({ path, target }) => [path, target]),
      Array.map(multiSessionFiles, ([path, target]) => [path, `~/${target}`])
    )
    const theme = await readItem({ directory, name: "theme" })
    assert.deepEqual(
      theme.files.map(({ target }) => target),
      [
        "~/src/components/auth/theme-plugin.ts",
        "~/src/components/auth/theme/appearance.ts"
      ]
    )
  })
})

await test("EffectCN declares the SDK and peers only where required", async () => {
  await withRegistryFixture(async ({ scratch, run }) => {
    run()
    for (const projection of [
      "effectcn",
      "effectcn/namespace",
      "styles/effectcn"
    ]) {
      const directory = join(scratch, "apps/docs/public/r", projection)
      for (const file of await readdir(directory)) {
        if (!file.endsWith(".json")) continue
        const name = file.slice(0, -5)
        const { files, dependencies = [] } = await readItem({ directory, name })
        const usesSdk = files.some((f) =>
          f.content.includes("@better-auth-ui/effect-ui")
        )
        const usesCore = files.some((f) =>
          f.content.includes("@better-auth-ui/core")
        )
        assert.deepEqual(
          dependencies.filter((dep) => dep.startsWith("@better-auth-ui/")),
          usesSdk
            ? sdkDependencies
            : usesCore
              ? ["@better-auth-ui/core@1.7.35"]
              : [],
          name
        )
        if (usesSdk) assert.ok(dependencies.includes("effect@4.2.0"), name)
        assert.equal(new Set(dependencies).size, dependencies.length, name)
      }
    }
  })
})

await test("editable Effect UI emails share one native layout", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    run()
    const root = join(scratch, "apps/docs/public/r")
    for (const projection of ["effectcn/namespace", "styles/effectcn"]) {
      const directory = join(root, projection)
      for (const name of Record.keys(emailFiles)) {
        const item = await readItem({ directory, name })
        assert.deepEqual(
          item.dependencies,
          name === "email-shared" ? ["effect@4.2.0"] : undefined
        )
        if (projection === "effectcn/namespace") {
          assert.deepEqual(
            item.registryDependencies,
            name === "email-shared" ? [] : ["@better-auth-ui/email-shared"]
          )
        }
        assert.deepEqual(
          item.files,
          await Promise.all(
            Array.map(emailFiles[name], async ([path, source]) => ({
              path,
              target: `~/${source}`,
              type: "registry:file",
              content: await readFile(join(example, source), "utf8")
            }))
          )
        )
      }
      for (const file of await readdir(directory)) {
        const name = file.slice(0, -5)
        const item = await readItem({ directory, name })
        assert.ok(
          !item.dependencies?.some((dep) =>
            /^(?:@types\/)?react(?:-dom|-email)?@/u.test(dep)
          ),
          name
        )
      }
    }
  })
})

await test("the portable namespace projects the complete standard registry", async () => {
  const config: unknown = JSON.parse(
    await readFile(new URL("../components.json", import.meta.url), "utf8")
  )
  assert.ok(
    typeof config === "object" && config !== null && "registries" in config
  )
  assert.deepEqual(config.registries, {
    "@effectcn": "https://www.effectcn.com/r/{name}.json",
    "@better-auth-ui":
      "https://better-auth-ui.com/r/effectcn/namespace/{name}.json"
  })

  await withRegistryFixture(async ({ scratch, run }) => {
    run()
    const standard = join(scratch, "apps/docs/public/r/effectcn")
    const portable = join(standard, "namespace")
    const names = Array.sort(await readdir(portable), Order.String)
    assert.deepEqual(
      names,
      Array.sort(
        (await readdir(standard)).filter((name) => name.endsWith(".json")),
        Order.String
      )
    )
    for (const name of ["organization-plugin", "auth-view", "user-button"]) {
      assert.ok(names.includes(`${name}.json`), name)
    }

    const owned = new Map<string, string>()
    for (const file of names) {
      const name = file.slice(0, -".json".length)
      const original = await readItem({ directory: standard, name })
      const item = await readItem({ directory: portable, name })
      const dependencies = original.registryDependencies?.map((address) => {
        const match =
          /^https:\/\/better-auth-ui\.com\/r\/effectcn\/([\w-]+)\.json$/u.exec(
            address
          )
        assert.ok(match?.[1], address)
        assert.ok(names.includes(`${match[1]}.json`), address)
        return `@better-auth-ui/${match[1]}`
      })
      assert.deepEqual(
        item,
        {
          ...original,
          ...(dependencies && { registryDependencies: dependencies })
        },
        name
      )
      for (const { target } of item.files) {
        assert.ok(
          !owned.has(target),
          `Duplicate namespace target ${target}: ${owned.get(target)} and ${name}`
        )
        owned.set(target, name)
      }
    }
  })
})

await test("Phone Number installs editable sign-in, recovery and account management with their shared dependencies", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    for (const mode of ["legacy", "effectcn"]) {
      const registry = join(scratch, mode)
      run("--local", registry, ...(mode === "effectcn" ? ["--effectcn"] : []))
      const targets = await installRegistryClosure({
        scratch,
        example,
        registry,
        item: "phone-number",
        consumer: join(scratch, `${mode}-phone`)
      })
      assert.deepEqual(
        [...targets]
          .filter((path) => path.startsWith("src/components/auth/"))
          .sort(),
        [
          ...siweFiles.map(([, path]) => path),
          ...phoneNumberFiles.map(([, path]) => path),
          `src/components/auth/${passwordStrengthMeter}.ts`
        ].sort()
      )
      if (mode === "legacy") {
        const item = await readItem({
          directory: registry,
          name: "phone-number"
        })
        assert.deepEqual(
          item.registryDependencies,
          [
            "siwe-shared",
            "nova",
            "card",
            "button",
            "input",
            passwordStrengthMeter
          ].map((name) => join(registry, `${name}.json`))
        )
      }
    }
  })
})

await test("Username installs its wrapper and the shared configured sign-in in both local projections", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    for (const mode of ["legacy", "effectcn"]) {
      const registry = join(scratch, mode)
      run("--local", registry, ...(mode === "effectcn" ? ["--effectcn"] : []))
      const consumer = join(scratch, `${mode}-username`)
      const targets = await installRegistryClosure({
        scratch,
        example,
        registry,
        item: "username-plugin",
        consumer
      })
      for (const name of [
        "username-plugin",
        "username-field",
        "username-field-availability",
        "auth",
        "sign-in",
        "sign-in-with-username"
      ])
        assert.ok(targets.has(`src/components/auth/${name}.ts`), name)
      const snippet = join(consumer, "usage.ts")
      await writeFile(
        snippet,
        `import { signInFromSettings, usernamePlugin } from "./src/components/auth/username-plugin"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
for (const enabled of [false,true]) {
 await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
   const signIn = yield* signInFromSettings
   const scene = yield* HtmlScene.make(signIn,{})
   scene.expect(HtmlLocator.label(enabled ? "Handle" : "Email")).toHaveAttribute("type", enabled ? "text" : "email")
 }).pipe(Effect.provide(AuthSettings.layer({authClient:createAuthClient(), plugins:enabled ? [usernamePlugin({localization:{username:"Handle"}})] : []})))))
}
`
      )
      const result = spawnSync("bun", ["--no-env-file", snippet], {
        cwd: consumer,
        encoding: "utf8"
      })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout, "")
      assert.equal(result.stderr, "")
    }
  })
})

await test("Two Factor installs both standalone views and their grouped entry", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    for (const projection of ["legacy", "effectcn"]) {
      const registry = join(scratch, projection)
      run(
        "--local",
        registry,
        ...(projection === "effectcn" ? ["--effectcn"] : [])
      )
      for (const item of Record.keys(twoFactorFiles)) {
        const targets = await installRegistryClosure({
          scratch,
          example,
          registry,
          item,
          consumer: join(scratch, `${projection}-${item}`)
        })
        const expected =
          item === "two-factor-plugin"
            ? Object.values(twoFactorFiles).flat()
            : twoFactorFiles[item]
        assert.deepEqual(
          [...targets]
            .filter(
              (path) =>
                path.startsWith("src/components/auth/") ||
                path.startsWith("src/lib/auth/")
            )
            .sort(),
          expected.map(([, path]) => path).sort()
        )
      }
    }
  })
})

await test("organization-plugin installs the grouped commands and all views in existing projections", async () => {
  await withRegistryFixture(async ({ scratch, example, run }) => {
    const legacy = join(scratch, "local-legacy")
    const direct = join(scratch, "local-direct")
    run("--local", legacy)
    run("--local", direct, "--effectcn")
    run()
    const hosted = join(scratch, "apps/docs/public/r")
    const expected = Array.sort(
      Object.entries(organizationFiles)
        .filter(
          ([item]) => item !== "team-switcher" && item !== "organization-teams"
        )
        .flatMap(([, files]) => files.map(([, target]) => target)),
      Order.String
    )
    for (const [mode, registry] of [
      ["local-legacy", legacy],
      ["local-direct", direct],
      ["hosted-canonical", join(hosted, "effectcn")],
      ["hosted-legacy", join(hosted, "effect-ui-kit")],
      ["hosted-style", join(hosted, "styles/effect-ui-kit")],
      ["hosted-direct", join(hosted, "styles/effectcn")]
    ] as const) {
      const consumer = join(scratch, `${mode}-plugin`)
      const targets = await installRegistryClosure({
        scratch,
        example,
        registry,
        item: "organization-plugin",
        consumer
      })
      for (const [item, dependencies] of [
        ["accept-invitation", ["organization-recipient-shared"]],
        ["user-invitations", ["organization-recipient-shared"]],
        ["team-switcher", ["organization-presentation"]],
        ["organization-roles", []],
        ["organization-teams", []],
        [
          "leave-organization-dialog",
          ["organization-lifecycle-shared", "organization-presentation"]
        ],
        [
          "delete-organization-dialog",
          ["organization-lifecycle-shared", "organization-presentation"]
        ],
        [
          "organization-danger-zone",
          [
            "leave-organization-dialog",
            "delete-organization-dialog",
            "organization-lifecycle-shared",
            "organization-presentation"
          ]
        ]
      ] as const) {
        const standalone = await installRegistryClosure({
          scratch,
          example,
          registry,
          item,
          consumer: join(scratch, `${mode}-${item}`)
        })
        const installedOrganizationTargets = [...standalone].filter((target) =>
          target.startsWith("src/components/auth/organization/")
        )
        const standaloneFiles = [item, ...dependencies].flatMap((name) =>
          organizationFiles[name].map(([, target]) => target)
        )
        assert.deepEqual(
          installedOrganizationTargets.toSorted(),
          standaloneFiles.toSorted(),
          `${mode}/${item}`
        )
      }
      const snippet = join(consumer, "usage.ts")
      await writeFile(
        snippet,
        `import assert from "node:assert/strict"
import { AcceptInvitation, AcceptInvitationEvent, OrganizationRoles, dynamicRoleLiveLayer, organizationPlugin, readOrganizationOptions, resolveOrganizationRoutes } from "./src/components/auth/organization/index"
import { organizationAuthViewPaths, resolveOrganizationAuthViewPaths } from "./src/components/auth/organization/organization-plugin"
assert.equal(typeof AcceptInvitation, "function")
assert.equal(typeof OrganizationRoles, "function")
assert.equal(typeof dynamicRoleLiveLayer, "function")
assert.deepEqual(organizationAuthViewPaths, { acceptInvitation: "accept-invitation" })
assert.equal(resolveOrganizationRoutes().acceptInvitationHref, "/auth/" + organizationAuthViewPaths.acceptInvitation)
const invitationOverride = { auth: { acceptInvitation: "join-team" } }
const overridden = resolveOrganizationAuthViewPaths(invitationOverride)
assert.deepEqual(overridden, { acceptInvitation: "join-team" })
assert.deepEqual(organizationPlugin({ viewPaths: invitationOverride }).authViewPaths, overridden)
assert.equal(resolveOrganizationRoutes({ viewPaths: invitationOverride }).acceptInvitationHref, "/auth/join-team")
assert.throws(() => resolveOrganizationAuthViewPaths({ auth: { acceptInvitation: "sign-in" } }), { message: "Invalid organization view paths" })
assert.equal(resolveOrganizationRoutes().read("/organization/@north/roles"), undefined)
assert.deepEqual(resolveOrganizationRoutes({ rolesEnabled: true }).read("/organization/@north/roles"), { slug: "north", page: "roles" })
assert.deepEqual(AcceptInvitationEvent.Rejected({ invitationId: "pending" }), { _tag: "Rejected", invitationId: "pending" })
const options = { slug: "north-studio", slugPrefix: "", viewPaths: { organization: { people: "members" } } }
const installed = readOrganizationOptions({ plugins: [organizationPlugin(options)] })
assert.deepEqual(installed, options)
const routes = resolveOrganizationRoutes(installed)
assert.equal(routes.href("north-studio", "people"), "/organization/north-studio/members")
assert.deepEqual(routes.read("/organization/north-studio/people"), { slug: "north-studio", page: "people" })
assert.deepEqual(readOrganizationOptions({ plugins: [] }), { slug: null, slugPrefix: "@" })
`
      )
      const result = spawnSync("bun", ["--no-env-file", snippet], {
        cwd: consumer,
        encoding: "utf8"
      })
      assert.equal(
        result.status,
        0,
        `${mode}: ${result.error ?? result.stderr}`
      )
      assert.equal(result.stdout, "")
      assert.equal(result.stderr, "")
      assert.deepEqual(
        Array.sort(
          [...targets].filter(
            (target) =>
              target.startsWith("src/components/auth/organization/") ||
              target === "src/organization-route-config.ts"
          ),
          Order.String
        ),
        expected,
        mode
      )
    }
  })
})

await test("the EffectCN local opt-in requires a local destination", async () => {
  await withRegistryFixture(async ({ scratch, invoke }) => {
    const result = invoke("--effectcn")
    assert.equal(result.status, 1)
    assert.equal(result.stdout, "")
    assert.match(result.stderr, /^Error: --effectcn requires --local$/mu)
    assert.deepEqual(await readdir(scratch), ["examples"])
  })
})
