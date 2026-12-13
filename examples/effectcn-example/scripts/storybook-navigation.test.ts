import { Array, pipe } from "effect"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { glob, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

// The catalog comes from Storybook, not CSF source strings or the last Docs build.
type Entry = { title: string; name: string; type: string }
async function catalog({
  project,
  directory
}: {
  readonly project: string
  readonly directory: string
}) {
  const path = join(directory, `${project}.json`)
  execFileSync(
    "bun",
    [
      "--no-env-file",
      "x",
      "--no-install",
      "storybook",
      "index",
      "--disable-telemetry",
      "-o",
      path
    ],
    {
      cwd: new URL(`../../${project}/`, import.meta.url),
      stdio: "pipe"
    }
  )
  const { entries }: { entries: globalThis.Record<string, Entry> } = JSON.parse(
    await readFile(path, "utf8")
  )
  return pipe(
    Object.entries(entries),
    Array.filter(([, entry]) => entry.type === "story"),
    Array.map(([id, { title, name }]) => ({
      group: title.slice(title.indexOf("/") + 1),
      id,
      name
    }))
  )
}

await test("EffectCN keeps supported views in shadcn's sidebar groups and order", async () => {
  const directory = await mkdtemp(join(tmpdir(), "effectcn-catalog-"))
  try {
    const reference = await catalog({
      project: "start-shadcn-example",
      directory
    })
    const actual = await catalog({ project: "effectcn-example", directory })
    const docs = new URL(
      "../../../apps/docs/content/docs/effectcn/",
      import.meta.url
    )
    const storyIds = new Set(Array.map(actual, ({ id }) => id))
    let embedCount = 0
    for await (const file of glob("**/*.mdx", { cwd: docs })) {
      const guide = await readFile(new URL(file, docs), "utf8")
      for (const [, id] of guide.matchAll(
        /<ZaidanStory\b[^>]*\bstoryId="([^"]+)"/gu
      )) {
        assert.ok(id && storyIds.has(id), `${file}: unknown story ${id}`)
        embedCount++
      }
    }
    assert.equal(embedCount, 70, "EffectCN documentation embeds")

    const supported = {
      Authentication: [
        "Auth",
        "Sign in",
        "Sign up",
        "Forgot password",
        "Reset password",
        "Sign out",
        "Verify email"
      ],
      User: ["User avatar", "User button", "User view"],
      "Account settings": [
        "Settings",
        "Account settings",
        "User profile",
        "Change email",
        "Security settings",
        "Change password",
        "Linked accounts",
        "Active sessions"
      ],
      "Component states": ["Reset link sent"]
    }
    const groups = new Set(
      Array.map(Object.keys(supported), (name) => `Components/${name}`)
    )
    const order = (entries: typeof actual) => [
      ...new Set(
        pipe(
          entries,
          Array.map(({ group }) => group),
          Array.filter((group) => groups.has(group))
        )
      )
    ]
    assert.deepEqual(order(actual), order(reference), "Shared sidebar groups")
    for (const [name, leaves] of Object.entries(supported)) {
      const select = (entries: typeof actual) =>
        pipe(
          entries,
          Array.filter(
            (entry) =>
              entry.group === `Components/${name}` &&
              leaves.includes(entry.name)
          ),
          Array.map((entry) => entry.name)
        )
      const expected = select(reference)
      assert.equal(
        expected.length,
        leaves.length,
        `Review the parity mapping for shadcn ${name}`
      )
      assert.deepEqual(select(actual), expected, name)
    }
    assert.deepEqual(
      actual
        .filter(({ group }) => group === "Components/Account settings")
        .map(({ id }) => id)
        .sort(),
      [
        "effect-ui-kit-security-settings--active-sessions",
        "effect-ui-kit-security-settings--change-password",
        "effect-ui-kit-security-settings--linked-accounts",
        "effect-ui-kit-security-settings--security-settings",
        "effect-ui-kit-settings--account-settings",
        "effect-ui-kit-settings--change-email",
        "effect-ui-kit-settings--settings",
        "effect-ui-kit-settings--user-profile"
      ],
      "The public settings iframe URLs are stable and limited to the documented previews"
    )
    const otpGroups = {
      "Components/Auth/Password Recovery OTP": [
        ["effect-ui-kit-auth-password-recovery-otp--ready", "Request Code"],
        [
          "effect-ui-kit-auth-password-recovery-otp--code-entry",
          "Reset Password"
        ],
        [
          "effect-ui-kit-auth-password-recovery-otp--request-pending",
          "Request Pending"
        ],
        [
          "effect-ui-kit-auth-password-recovery-otp--request-unconfirmed",
          "Request Unconfirmed"
        ],
        [
          "effect-ui-kit-auth-password-recovery-otp--reset-pending",
          "Reset Pending"
        ],
        [
          "effect-ui-kit-auth-password-recovery-otp--reset-unconfirmed",
          "Reset Unconfirmed"
        ],
        ["effect-ui-kit-auth-password-recovery-otp--complete", "Complete"]
      ],
      "Components/Verify Email OTP": [
        [
          "effect-ui-kit-verify-email-otp--ready",
          "Verify email with a code (fixture)"
        ],
        ["effect-ui-kit-verify-email-otp--sending", "Sending"],
        ["effect-ui-kit-verify-email-otp--code-entry", "Code Entry"],
        ["effect-ui-kit-verify-email-otp--unconfirmed", "Unconfirmed"],
        ["effect-ui-kit-verify-email-otp--verified", "Verified"]
      ]
    }
    for (const [group, expected] of Object.entries(otpGroups)) {
      assert.deepEqual(
        pipe(
          actual,
          Array.filter((story) => story.group === group),
          Array.map(({ id, name }) => [id, name])
        ),
        expected,
        group
      )
      groups.add(group)
    }
    assert.deepEqual(order(actual), [
      ...order(reference),
      ...Object.keys(otpGroups)
    ])

    const corePluginsGroup = "Plugins/Core plugins"
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === corePluginsGroup && /username/iu.test(name)
      )
    )
    assert.deepEqual(
      actual
        .filter(({ group }) => group === corePluginsGroup)
        .map(({ id }) => id)
        .sort(),
      [
        "effect-ui-api-key--api-keys-preview",
        "effect-ui-magic-link--preview",
        "effect-ui-passkey--passkeys-preview",
        "effect-ui-passkey--sign-in-preview",
        "effect-ui-theme--appearance",
        "effect-ui-theme--user-button",
        "effect-ui-username--sign-in",
        "effect-ui-username--sign-up",
        "effect-ui-username--user-profile"
      ]
    )
    assert.ok(
      reference.some(
        ({ group, name }) => group === corePluginsGroup && name === "Magic link"
      )
    )
    assert.ok(
      reference.some(
        ({ group, name }) => group === corePluginsGroup && name === "Theme"
      )
    )
    assert.ok(
      reference.some(
        ({ group, name }) => group === corePluginsGroup && name === "Passkeys"
      )
    )
    const referenceKeys = reference.find(
      ({ group, name }) => group === corePluginsGroup && name === "API keys"
    )
    assert.ok(referenceKeys)
    assert.deepEqual(
      actual.find(({ id }) => id === "effect-ui-api-key--api-keys-preview"),
      { ...referenceKeys, id: "effect-ui-api-key--api-keys-preview" }
    )
    groups.add(corePluginsGroup)
    const helpersGroup = "Plugins/Authentication helpers"
    const adminStory = reference.find(
      ({ group, name }) => group === helpersGroup && name === "Admin"
    )
    assert.ok(adminStory)
    assert.deepEqual(
      actual.filter(({ group }) => group === helpersGroup),
      [{ ...adminStory, id: "effect-ui-admin--admin-preview" }]
    )
    groups.add(helpersGroup)
    const integrationsGroup = "Plugins/Integrations"
    const walletStory = reference.find(
      ({ id }) =>
        id === "shadcn-ui-plugins-integrations--wallet-accounts-preview"
    )
    assert.ok(walletStory)
    assert.equal(walletStory.group, integrationsGroup)
    assert.equal(walletStory.name, "Wallet accounts")
    const supportedIntegrations = new Map([
      [walletStory.id, "effect-ui-siwe--wallet-accounts-preview"],
      [
        "shadcn-ui-plugins-integrations--o-auth-clients-preview",
        "effect-ui-oauth-provider--o-auth-clients-preview"
      ],
      [
        "shadcn-ui-plugins-integrations--agent-authorizations-preview",
        "effect-ui-agent-auth--agent-authorizations-preview"
      ]
    ])
    const installedIntegrations = reference.flatMap((entry) => {
      const id = supportedIntegrations.get(entry.id)
      return entry.group === integrationsGroup && id ? [{ ...entry, id }] : []
    })
    assert.equal(installedIntegrations.length, 3)
    assert.deepEqual(
      actual.filter(({ group }) => group === integrationsGroup),
      installedIntegrations
    )
    groups.add(integrationsGroup)
    const advancedAuthGroup = "Plugins/Advanced authentication"
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === advancedAuthGroup && name === "Device authorization"
      )
    )
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === advancedAuthGroup && name === "Two-factor settings"
      ),
      "The shadcn two-factor settings preview belongs to Advanced authentication"
    )
    assert.deepEqual(
      actual
        .filter(({ group }) => group === advancedAuthGroup)
        .sort((left, right) => left.id.localeCompare(right.id))
        .map(({ id, name }) => [id, name]),
      [
        ["effect-ui-device-authorization--preview", "Device authorization"],
        ["security-two-factor--challenge", "Two-factor challenge"],
        ["security-two-factor--settings", "Two-factor settings"]
      ],
      "Device authorization and both two-factor embeds belong to Advanced authentication"
    )
    groups.add(advancedAuthGroup)
    const organizationGroup = "Plugins/Organization"
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === organizationGroup && name === "Organization switcher"
      ),
      "The shadcn organization switcher belongs to the plugin gallery"
    )
    const organizationStories = actual.filter(
      ({ group }) => group === organizationGroup
    )
    assert.deepEqual(
      organizationStories.map(({ id }) => id).sort(),
      [
        "effect-ui-kit-organizations--accept-invitation",
        "effect-ui-kit-organizations--change-organization-logo",
        "effect-ui-kit-organizations--create-organization-dialog",
        "effect-ui-kit-organizations--delete-organization-dialog",
        "effect-ui-kit-organizations--invite-member-dialog",
        "effect-ui-kit-organizations--invite-member-dialog-multiple-roles",
        "effect-ui-kit-organizations--leave-organization-dialog",
        "effect-ui-kit-organizations--organization",
        "effect-ui-kit-organizations--organization-danger-zone",
        "effect-ui-kit-organizations--organization-invitations",
        "effect-ui-kit-organizations--organization-members",
        "effect-ui-kit-organizations--organization-people",
        "effect-ui-kit-organizations--organization-profile",
        "effect-ui-kit-organizations--organization-settings",
        "effect-ui-kit-organizations--organization-switcher",
        "effect-ui-kit-organizations--organizations",
        "effect-ui-kit-organizations--organizations-settings",
        "effect-ui-kit-organizations--user-invitations"
      ],
      "The organization plugin's component and composition previews have stable IDs"
    )
    for (const { id, name } of [
      { id: "effect-ui-kit-organizations--organization", name: "Organization" },
      {
        id: "effect-ui-kit-organizations--organization-settings",
        name: "Organization settings"
      }
    ])
      assert.equal(
        organizationStories.find((story) => story.id === id)?.name,
        name
      )
    groups.add(organizationGroup)
    const teamSwitcherGroup = `${organizationGroup}/Team switcher`
    const teamStories = actual
      .filter(({ group }) => group === teamSwitcherGroup)
      .map(({ id }) => id)
      .sort()
    assert.deepEqual(teamStories, [
      "effect-ui-kit-team-switcher--empty",
      "effect-ui-kit-team-switcher--team-switcher"
    ])
    const teamGuide = await readFile(
      new URL(
        "../../../apps/docs/content/docs/effectcn/plugins/organization/team-switcher.mdx",
        import.meta.url
      ),
      "utf8"
    )
    const preview = /<ZaidanStory\s+storyId="([^"]+)"/u.exec(teamGuide)?.[1]
    assert.ok(
      preview && teamStories.includes(preview),
      "The team guide preview resolves to a generated story"
    )
    groups.add(teamSwitcherGroup)
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === organizationGroup && name === "Organization roles"
      )
    )
    const rolesGroup = `${organizationGroup}/Roles`
    const roleStories = actual
      .filter(({ group }) => group === rolesGroup)
      .map(({ id }) => id)
      .sort()
    assert.deepEqual(roleStories, [
      "effect-ui-kit-organization-roles--catalogue",
      "effect-ui-kit-organization-roles--denied",
      "effect-ui-kit-organization-roles--empty"
    ])
    const rolesGuide = await readFile(
      new URL(
        "../../../apps/docs/content/docs/effectcn/plugins/organization/organization-roles.mdx",
        import.meta.url
      ),
      "utf8"
    )
    const rolesPreview = /<ZaidanStory\s+storyId="([^"]+)"/u.exec(
      rolesGuide
    )?.[1]
    assert.ok(
      rolesPreview && roleStories.includes(rolesPreview),
      "The Roles guide preview resolves to a generated story"
    )
    groups.add(rolesGroup)
    assert.ok(
      reference.some(
        ({ group, name }) =>
          group === organizationGroup && name === "Organization teams"
      )
    )
    const teamsGroup = `${organizationGroup}/Teams`
    const teamsCatalogueStories = actual
      .filter(({ group }) => group === teamsGroup)
      .map(({ id }) => id)
      .sort()
    assert.deepEqual(teamsCatalogueStories, [
      "effect-ui-kit-organization-teams--catalogue",
      "effect-ui-kit-organization-teams--denied",
      "effect-ui-kit-organization-teams--empty"
    ])
    const teamsGuide = await readFile(
      new URL(
        "../../../apps/docs/content/docs/effectcn/plugins/organization/organization-teams.mdx",
        import.meta.url
      ),
      "utf8"
    )
    const teamsPreview = /<ZaidanStory\s+storyId="([^"]+)"/u.exec(
      teamsGuide
    )?.[1]
    assert.ok(teamsPreview && teamsCatalogueStories.includes(teamsPreview))
    groups.add(teamsGroup)
    for (const { group } of actual)
      assert.ok(
        groups.has(group) || group.startsWith("Components/Component states/"),
        `Unmapped group: ${group}`
      )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
