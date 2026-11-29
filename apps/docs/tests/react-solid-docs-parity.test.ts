import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { readDocsFile } from "./read-docs-file"

const docsRoot = join(import.meta.dirname, "../content/docs")

async function readMeta(
  framework: "react" | "solid",
  area: "queries" | "mutations"
) {
  try {
    return JSON.parse(await readDocsFile(framework, area, "meta.json")) as {
      pages: string[]
    }
  } catch (error) {
    throw new Error(`Failed to read docs meta for ${framework}/${area}`, {
      cause: error
    })
  }
}

function pageSlugs(pages: string[]) {
  return pages.filter((page) => !page.startsWith("---"))
}

function expectPagesExist(
  framework: "react" | "solid",
  area: "queries" | "mutations",
  pages: string[]
) {
  for (const page of pageSlugs(pages)) {
    expect(existsSync(join(docsRoot, framework, area, `${page}.mdx`))).toBe(
      true
    )
  }
}

const sharedQueryPages = [
  "session",
  "user",
  "authenticate",
  "public-oauth-client",
  "list-accounts",
  "account-info",
  "list-sessions",
  "list-device-sessions",
  "list-passkeys"
]

const apiKeyQueryPages = ["list-api-keys"]

const oauthProviderQueryPages = ["list-oauth-consents"]

const organizationQueryPages = [
  "active-organization",
  "full-organization",
  "list-organizations",
  "list-members",
  "list-invitations",
  "list-user-invitations",
  "has-permission"
]

const sharedAuthMutationPages = [
  "sign-in-email",
  "sign-in-username",
  "sign-in-magic-link",
  "sign-in-email-otp",
  "sign-in-phone-number",
  "sign-in-passkey",
  "sign-in-social",
  "sign-up-email",
  "sign-out",
  "request-password-reset",
  "reset-password",
  "send-verification-email",
  "send-verification-otp",
  "verify-email-otp",
  "request-password-reset-otp",
  "reset-password-otp",
  "send-phone-number-otp",
  "verify-phone-number",
  "request-phone-number-password-reset",
  "reset-phone-number-password",
  "is-username-available",
  "oauth-consent",
  "oauth-continue",
  "verify-device-code",
  "approve-device",
  "deny-device",
  "send-two-factor-otp",
  "verify-totp",
  "verify-two-factor-otp",
  "verify-backup-code"
]

const sharedMutationPages = [
  ...sharedAuthMutationPages,
  "update-user",
  "change-email",
  "request-email-change-otp",
  "change-email-otp",
  "change-password",
  "delete-user",
  "link-social",
  "unlink-account",
  "add-passkey",
  "delete-passkey",
  "enable-two-factor",
  "disable-two-factor",
  "get-totp-uri",
  "generate-backup-codes",
  "revoke-session",
  "revoke-multi-session",
  "set-active-session"
]

const apiKeyMutationPages = ["create-api-key", "delete-api-key"]

const oauthProviderMutationPages = ["delete-oauth-consent"]

const organizationMutationPagesReact = [
  "create-organization",
  "update-organization",
  "delete-organization",
  "set-active-organization",
  "invite-member",
  "remove-member",
  "update-member-role",
  "leave-organization",
  "accept-invitation",
  "cancel-invitation",
  "reject-invitation",
  "check-slug"
]

const organizationMutationPagesSolid = [
  "create-organization",
  "update-organization",
  "delete-organization",
  "set-active-organization",
  "invite-member",
  "remove-member",
  "update-member-role",
  "leave-organization",
  "accept-invitation",
  "cancel-invitation",
  "reject-invitation",
  "check-organization-slug"
]

describe("React/Solid docs parity", () => {
  it("keeps react and solid query docs aligned with documented runtime families", async () => {
    const reactQueriesMeta = await readMeta("react", "queries")
    const solidQueriesMeta = await readMeta("solid", "queries")

    const expectedReact = [
      ...sharedQueryPages,
      ...apiKeyQueryPages,
      ...oauthProviderQueryPages,
      ...organizationQueryPages
    ]
    const expectedSolid = [
      ...sharedQueryPages,
      ...apiKeyQueryPages,
      ...oauthProviderQueryPages,
      ...organizationQueryPages
    ]

    expect(reactQueriesMeta.pages).toStrictEqual(
      expect.arrayContaining(["index", "---Settings---", ...expectedReact])
    )
    expect(solidQueriesMeta.pages).toStrictEqual(
      expect.arrayContaining(["index", "---Settings---", ...expectedSolid])
    )

    expectPagesExist("react", "queries", expectedReact)
    expectPagesExist("solid", "queries", expectedSolid)
  })

  it("keeps react and solid mutation docs aligned with documented runtime families", async () => {
    const reactMutationsMeta = await readMeta("react", "mutations")
    const solidMutationsMeta = await readMeta("solid", "mutations")

    const expectedReact = [
      ...sharedMutationPages,
      ...apiKeyMutationPages,
      ...oauthProviderMutationPages,
      ...organizationMutationPagesReact
    ]
    const expectedSolid = [
      ...sharedMutationPages,
      ...apiKeyMutationPages,
      ...oauthProviderMutationPages,
      ...organizationMutationPagesSolid
    ]

    expect(reactMutationsMeta.pages).toStrictEqual(
      expect.arrayContaining(["index", "---Settings---", ...expectedReact])
    )
    expect(solidMutationsMeta.pages).toStrictEqual(
      expect.arrayContaining(["index", "---Settings---", ...expectedSolid])
    )

    expectPagesExist("react", "mutations", expectedReact)
    expectPagesExist("solid", "mutations", expectedSolid)
  })

  it("keeps Solid auth mutation docs ordered and documents options factories", async () => {
    const solidMutationsMeta = await readMeta("solid", "mutations")
    const authStart = solidMutationsMeta.pages.indexOf("---Auth---") + 1
    const authEnd = solidMutationsMeta.pages.indexOf("---Settings---")

    expect(solidMutationsMeta.pages.slice(authStart, authEnd)).toStrictEqual(
      sharedAuthMutationPages
    )

    for (const page of sharedAuthMutationPages) {
      const content = await readDocsFile("solid", "mutations", `${page}.mdx`)

      expect(content).toContain("## Options factory")
    }
  })

  it("removes stale solid-only wording that contradicts runtime parity", async () => {
    const solidListApiKeys = await readDocsFile(
      "solid",
      "queries",
      "list-api-keys.mdx"
    )
    const solidCreateApiKey = await readDocsFile(
      "solid",
      "mutations",
      "create-api-key.mdx"
    )
    const solidMutationsIndex = await readDocsFile(
      "solid",
      "mutations",
      "index.mdx"
    )

    expect(solidListApiKeys).not.toContain("no React docs counterpart")
    expect(solidListApiKeys).not.toContain("intentionally has no React")
    expect(solidCreateApiKey).not.toContain(
      "React docs do not currently have a matching page"
    )
    expect(solidMutationsIndex).not.toContain(
      "not purpose-built `use*` mutation hooks"
    )
  })

  it("keeps Solid settings query docs aligned with React invalidation guidance", async () => {
    const solidSettingsQueries = [
      ["list-accounts", "listAccountsOptions", "@better-auth-ui/core"],
      ["account-info", "accountInfoOptions", "@better-auth-ui/core"],
      ["list-sessions", "listSessionsOptions", "@better-auth-ui/core"],
      [
        "list-device-sessions",
        "listDeviceSessionsOptions",
        "@better-auth-ui/core/plugins/multi-session"
      ],
      [
        "list-passkeys",
        "listPasskeysOptions",
        "@better-auth-ui/core/plugins/passkey"
      ],
      [
        "list-api-keys",
        "listApiKeysOptions",
        "@better-auth-ui/core/plugins/api-key"
      ]
    ] as const

    for (const [page, factory, packageName] of solidSettingsQueries) {
      const content = await readDocsFile("solid", "queries", `${page}.mdx`)

      expect(content).toContain("## Invalidation")
      expect(content).toContain(`import { ${factory} } from "${packageName}"`)
      expect(content).toContain(`${factory}(authClient, userId`)
    }
  })

  it("documents Solid organization query prefetch helpers", async () => {
    const solidOrganizationQueries = [
      ["active-organization", "ensureActiveOrganization"],
      ["full-organization", "ensureFullOrganization"],
      ["list-organizations", "ensureListOrganizations"],
      ["list-members", "ensureListOrganizationMembers"],
      ["list-invitations", "ensureListOrganizationInvitations"],
      ["list-user-invitations", "ensureListUserInvitations"],
      ["has-permission", "ensureHasPermission"]
    ] as const

    for (const [page, helper] of solidOrganizationQueries) {
      const content = await readDocsFile("solid", "queries", `${page}.mdx`)

      expect(content).toContain("## Server-side prefetching")
      expect(content).toContain("@better-auth-ui/solid")
      expect(content).toContain(`${helper}(queryClient, authClient, userId`)
      expect(content).toContain("client-shaped `authClient`/`userId` signature")
      expect(content).toContain(
        "@better-auth-ui/core/plugins/organization/server"
      )
      expect(content).toContain("server-auth Organization helpers")
      expect(content).not.toContain("not currently exported")
    }
  })

  it("documents server-side prefetch entrypoints with the correct API shape", async () => {
    const reactSession = await readDocsFile("react", "queries", "session.mdx")
    const solidSession = await readDocsFile("solid", "queries", "session.mdx")
    const reactListApiKeys = await readDocsFile(
      "react",
      "queries",
      "list-api-keys.mdx"
    )
    const reactActiveOrganization = await readDocsFile(
      "react",
      "queries",
      "active-organization.mdx"
    )
    const reactHasPermission = await readDocsFile(
      "react",
      "queries",
      "has-permission.mdx"
    )
    const reactSsr = await readDocsFile("react", "ssr.mdx")
    const solidSsr = await readDocsFile("solid", "ssr.mdx")

    expect(reactSession).toContain("@better-auth-ui/core/server")
    expect(reactSession).toContain("ensureSessionServer(queryClient, auth")
    expect(reactSession).toContain("headers: getRequestHeaders()")
    expect(reactSession).toContain(
      "packages/core/src/server/queries/auth/session-query-server.ts"
    )

    expect(solidSession).toContain("@better-auth-ui/core/server")
    expect(solidSession).toContain("ensureSessionServer(queryClient, auth")
    expect(solidSession).toContain("headers: request.headers")
    expect(solidSession).toContain("canonical session server-auth entrypoint")
    expect(solidSession).toContain(
      "packages/core/src/server/queries/auth/session-query-server.ts"
    )

    expect(reactListApiKeys).toContain(
      "@better-auth-ui/core/plugins/api-key/server"
    )
    expect(reactListApiKeys).toContain(
      "ensureListApiKeys(queryClient, auth, userId"
    )
    expect(reactActiveOrganization).toContain(
      "@better-auth-ui/core/plugins/organization/server"
    )
    expect(reactActiveOrganization).toContain(
      "ensureActiveOrganization(queryClient, auth, userId"
    )
    expect(reactHasPermission).toContain(
      "@better-auth-ui/core/plugins/organization/server"
    )
    expect(reactHasPermission).toContain(
      "ensureHasPermission(queryClient, auth, userId"
    )
    expect(reactHasPermission).toContain("body: {")
    expect(reactHasPermission).toContain(
      'permissions: { organization: ["update"] }'
    )

    expect(reactSsr).toContain(
      "Available `@better-auth-ui/core/server` helper families include"
    )
    expect(reactSsr).toContain("@better-auth-ui/core/plugins/api-key/server")
    expect(reactSsr).toContain(
      "@better-auth-ui/core/plugins/multi-session/server"
    )
    expect(reactSsr).toContain("@better-auth-ui/core/plugins/passkey/server")
    expect(reactSsr).toContain(
      "@better-auth-ui/core/plugins/organization/server"
    )
    expect(reactSsr).toContain("ensureListApiKeys")
    expect(reactSsr).toContain("listApiKeysOptions")
    expect(reactSsr).toContain("ensureAccountInfo")
    expect(reactSsr).toContain("listDeviceSessionsOptions")
    expect(reactSsr).toContain("ensureActiveOrganization")
    expect(reactSsr).toContain("activeOrganizationOptions")
    expect(reactSsr).toContain("ensureFullOrganization")
    expect(reactSsr).toContain("hasPermissionOptions")
    expect(reactSsr).not.toContain("Settings/passkey")
    expect(reactSsr).not.toContain(
      "Available server query helper families include"
    )
    expect(reactSsr).not.toContain("pattern for `accountInfo`")
    expect(reactSsr).not.toContain("pattern for `fullOrganization`")
    expect(reactSsr).not.toContain("equivalents for `listAccounts`")
    expect(reactSsr).not.toContain("equivalents for `accountInfo`")
    expect(reactSsr).not.toContain("equivalents for `listPasskeys`")
    expect(reactSsr).not.toContain("equivalents for `hasPermission`")
    expect(reactSsr).toContain(
      "Better Auth server instance instead of `authClient`"
    )

    expect(solidSsr).toContain(
      "Available `@better-auth-ui/core/server` exports include"
    )
    expect(solidSsr).toContain("@better-auth-ui/core/plugins/api-key/server")
    expect(solidSsr).toContain(
      "@better-auth-ui/core/plugins/multi-session/server"
    )
    expect(solidSsr).toContain("@better-auth-ui/core/plugins/passkey/server")
    expect(solidSsr).toContain(
      "@better-auth-ui/core/plugins/organization/server"
    )
    expect(solidSsr).not.toContain("OrganizationAuthServer")
    expect(solidSsr).toContain("ensureListSessions")
    expect(solidSsr).toContain("ensureActiveOrganization")
    expect(solidSsr).not.toContain("Settings/passkey")
    expect(solidSsr).not.toContain("server-auth API is provided for session")
    expect(solidSsr).not.toContain("intentionally narrower")
    expect(solidSsr).not.toContain("client-shaped cache helpers re-exported")
  })
})
