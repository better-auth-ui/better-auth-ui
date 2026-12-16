import { Array, Option, pipe } from "effect"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { isAbsolute, join, posix } from "node:path"
import { parseArgs } from "node:util"

const example = new URL("../", import.meta.url)
const docs = new URL("../../../apps/docs/public/r/", import.meta.url)
const hostedBase = "https://better-auth-ui.com/r/effect-ui-kit/"
const { values } = parseArgs({
  options: { local: { type: "string" }, effectcn: { type: "boolean" } }
})
const local = values.local
if (local !== undefined && !isAbsolute(local)) {
  throw new Error("--local must be an absolute output directory")
}
if (values.effectcn && local === undefined) {
  throw new Error("--effectcn requires --local")
}
const legacyDestinations =
  local === undefined
    ? [new URL("effect-ui-kit/", docs), new URL("styles/effect-ui-kit/", docs)]
    : [local]

const itemAddress = (name: string) =>
  local === undefined
    ? `${hostedBase}${name}.json`
    : join(local, `${name}.json`)

const kit = ["effect@4.2.0"]

type Item = {
  readonly name: string
  readonly title: string
  readonly description?: string
  // Keep public file labels and old consumer paths stable when a source moves.
  readonly files: readonly (readonly [
    path: string,
    source: `src/${string}`,
    legacyTarget?: `src/${string}`
  ])[]
  readonly dependencies?: readonly string[]
  readonly items?: readonly string[]
  readonly type?: "registry:ui" | "registry:style"
}

const primitives = [
  "button",
  "field",
  "input",
  "checkbox",
  "separator"
] as const

const legacyAliasTargets = new Map([
  ...Array.map(
    primitives,
    (name) => [`#ui/${name}`, `src/components/ui/${name}`] as const
  ),
  ["#ui/toast", "src/components/ui/toast-visual"],
  ["#lib/cn", "src/components/lib/cn"]
])

// Older install URLs work without package imports or an EffectCN namespace.
function projectLegacyImports(
  content: string,
  { target }: { readonly target: string }
) {
  return content.replaceAll(
    /\bfrom "(#(?:ui|lib)\/[\w/-]+)"/gu,
    (_, name: string) => {
      const maybeDestination = Option.fromUndefinedOr(
        legacyAliasTargets.get(name)
      )
      if (Option.isNone(maybeDestination)) {
        throw new Error(`No legacy install path for ${name}`)
      }

      const relative = posix.relative(
        posix.dirname(target),
        maybeDestination.value
      )
      return `from "${relative.startsWith(".") ? relative : `./${relative}`}"`
    }
  )
}

const toasterFile = ["ui/toaster.ts", "src/components/ui/toaster.ts"] as const
const passwordStrengthMeter = "password-strength-meter"

const signInRoles = [
  "definition",
  "init",
  "commands",
  "update",
  "credentials",
  "methods",
  "view",
  "styles"
] as const

const signUpRoles = [
  "definition",
  "init",
  "commands",
  "update",
  "view"
] as const

const installedSettingsFiles = (names: readonly string[]): Item["files"] =>
  Array.map(names, (name) => [
    `auth/settings/${name}.ts`,
    `src/components/auth/settings/${name}.ts`
  ])

const installedSecurityFiles = (names: readonly string[]): Item["files"] =>
  installedSettingsFiles(Array.map(names, (name) => `security/${name}`))

const accountSettingsFiles = [
  "account-settings",
  "appearance",
  "commands",
  "definition",
  "manage-accounts",
  "theme-preview",
  "update",
  "view"
] as const

const installedOrganizationFiles = (names: readonly string[]): Item["files"] =>
  Array.map(names, (name) => [
    `auth/organization/${name}.ts`,
    `src/components/auth/organization/${name}.ts`
  ])

const installedAuthFiles = (...names: string[]): Item["files"] =>
  Array.map(names, (name) => [
    `auth/${name}.ts`,
    `src/components/auth/${name}.ts`
  ])

const twoFactorItems = [
  {
    name: "two-factor-challenge",
    title: "TwoFactorChallenge",
    description:
      "Requires a Better Auth server with two-factor verification enabled.",
    dependencies: ["better-auth@1.7.30", ...kit],
    items: ["nova"],
    files: installedAuthFiles(
      "security-two-factor-challenge/two-factor-challenge",
      "security-two-factor-challenge/challenge-card"
    )
  },
  {
    name: "two-factor-settings",
    title: "TwoFactorSettings",
    description:
      "Requires the same-origin /api/auth/security-settings/two-factor management endpoints.",
    dependencies: ["uqr@0.1.3", ...kit],
    items: ["nova", "card", "button"],
    files: installedAuthFiles(
      "security-two-factor/two-factor-settings",
      "security-two-factor/dialog",
      "security-two-factor/contract"
    )
  },
  {
    name: "two-factor-plugin",
    title: "Two Factor Plugin",
    items: ["two-factor-settings", "two-factor-challenge"],
    files: [
      ...installedAuthFiles("two-factor-plugin"),
      ["lib/auth/two-factor-methods.ts", "src/lib/auth/two-factor-methods.ts"]
    ]
  }
] satisfies readonly Item[]

const organizationItems = [
  {
    name: "organization-presentation",
    title: "Shared organization presentation",
    dependencies: kit,
    items: [],
    files: installedOrganizationFiles(["presentation", "logo-image"])
  },
  {
    name: "organization-shared",
    title: "Shared organization runtime",
    dependencies: kit,
    items: ["nova", "organization-presentation"],
    files: [
      ...installedOrganizationFiles([
        "commands",
        "live",
        "organization-slug-check"
      ]),
      ["auth/organization/route-config.ts", "src/organization-route-config.ts"]
    ]
  },
  {
    name: "create-organization-dialog",
    title: "Create Organization Dialog",
    items: ["organization-shared", "button", "input"],
    files: installedOrganizationFiles(["create-organization-dialog"])
  },
  {
    name: "organization-switcher",
    title: "Organization Switcher",
    items: [
      "organization-shared",
      "create-organization-dialog",
      "button",
      "user-avatar"
    ],
    files: installedOrganizationFiles(["organization-switcher"])
  },
  {
    name: "team-switcher",
    title: "Team Switcher",
    dependencies: kit,
    items: ["nova", "button", "organization-presentation"],
    files: installedOrganizationFiles([
      "team-switcher",
      "team-switcher-commands",
      "team-switcher-live"
    ])
  },
  {
    name: "organization-teams",
    title: "Organization Teams",
    description:
      "Manage teams and view authorized rosters in the opened organization.",
    dependencies: kit,
    items: ["nova", "button", "input"],
    files: installedOrganizationFiles([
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
    ])
  },
  {
    name: "organization-roles",
    title: "Organization Roles",
    description:
      "View, create, edit and delete dynamic roles in the opened organization.",
    dependencies: kit,
    items: ["nova", "button", "input"],
    files: installedOrganizationFiles([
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
    ])
  },
  {
    name: "organizations",
    title: "Organizations",
    items: [
      "organization-shared",
      "create-organization-dialog",
      "card",
      "button"
    ],
    files: installedOrganizationFiles(["organizations"])
  },
  {
    name: "change-organization-logo",
    title: "Change Organization Logo",
    items: ["organization-shared", "card", "button", "input"],
    files: installedOrganizationFiles([
      "change-organization-logo",
      "logo-upload",
      "logo-view",
      "profile-commands",
      "profile-definition",
      "profile-editor",
      "profile-live",
      "profile-view"
    ])
  },
  {
    name: "organization-profile",
    title: "Organization Profile",
    items: ["change-organization-logo"],
    files: installedOrganizationFiles(["organization-profile"])
  },
  {
    name: "invite-member-dialog",
    title: "Invite Member Dialog",
    dependencies: kit,
    items: ["nova", "button", "input", "organization-presentation"],
    files: installedOrganizationFiles([
      "invite-member-dialog",
      "people-commands",
      "people-live",
      "resend-invitation-commands",
      "resend-invitation-live"
    ])
  },
  {
    name: "edit-member-roles-dialog",
    title: "Edit Member Roles Dialog",
    items: ["invite-member-dialog"],
    files: installedOrganizationFiles([
      "edit-member-roles-dialog",
      "member-role-commands",
      "member-role-live"
    ])
  },
  {
    name: "remove-member-dialog",
    title: "Remove Member Dialog",
    items: ["invite-member-dialog"],
    files: installedOrganizationFiles([
      "remove-member-dialog",
      "member-removal-commands",
      "member-removal-live"
    ])
  },
  {
    name: "organization-members",
    title: "Organization Members",
    items: [
      "edit-member-roles-dialog",
      "remove-member-dialog",
      "leave-organization-dialog",
      "user-avatar"
    ],
    // Both lists use the same roster; give its files one registry owner.
    files: installedOrganizationFiles([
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
    ])
  },
  {
    name: "organization-invitations",
    title: "Organization Invitations",
    items: ["organization-members"],
    files: installedOrganizationFiles([
      "organization-invitations",
      "cancel-invitation-live"
    ])
  },
  {
    name: "organization-recipient-shared",
    title: "Shared invitation recipient runtime",
    dependencies: kit,
    items: ["nova", "button", "card"],
    files: installedOrganizationFiles(["recipient-commands", "recipient-live"])
  },
  {
    name: "user-invitations",
    title: "User Invitations",
    items: ["organization-recipient-shared"],
    files: installedOrganizationFiles(["user-invitations"])
  },
  {
    name: "accept-invitation",
    title: "Accept Invitation",
    items: ["organization-recipient-shared", "user-avatar"],
    files: installedOrganizationFiles(["accept-invitation"])
  },
  {
    name: "organization-people",
    title: "Organization People",
    items: ["organization-members", "organization-invitations"],
    files: installedOrganizationFiles(["organization-people"])
  },
  {
    name: "organization-lifecycle-shared",
    title: "Shared organization lifecycle confirmation",
    dependencies: kit,
    items: ["organization-presentation", "nova", "button", "card"],
    files: installedOrganizationFiles([
      "lifecycle-commands",
      "lifecycle-dialog",
      "lifecycle-live"
    ])
  },
  {
    name: "leave-organization-dialog",
    title: "Leave Organization Dialog",
    items: ["organization-lifecycle-shared"],
    files: installedOrganizationFiles(["leave-organization-dialog"])
  },
  {
    name: "delete-organization-dialog",
    title: "Delete Organization Dialog",
    items: ["organization-lifecycle-shared"],
    files: installedOrganizationFiles(["delete-organization-dialog"])
  },
  {
    name: "organization-danger-zone",
    title: "Organization Danger Zone",
    items: [
      "leave-organization-dialog",
      "delete-organization-dialog",
      "separator"
    ],
    files: installedOrganizationFiles(["organization-danger-zone"])
  },
  {
    name: "organization-plugin",
    title: "Organization Plugin",
    items: [
      "organization-switcher",
      "organizations",
      "organization-profile",
      "organization-danger-zone",
      "organization-people",
      "organization-roles",
      "user-invitations",
      "accept-invitation"
    ],
    files: installedOrganizationFiles(["organization-plugin", "index"])
  }
] satisfies readonly Item[]

const emailItems = [
  {
    name: "email-shared",
    title: "Email layout",
    dependencies: ["effect@4.2.0"],
    items: [],
    files: installedAuthFiles("email/email-layout")
  },
  {
    name: "reset-password-email",
    title: "Reset Password Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/reset-password")
  },
  {
    name: "email-verification-email",
    title: "Email Verification Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/email-verification")
  },
  {
    name: "magic-link-email",
    title: "Magic Link Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/magic-link")
  },
  {
    name: "otp-email",
    title: "OTP Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/otp")
  },
  {
    name: "change-email-confirmation-email",
    title: "Change Email Confirmation Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/change-email-confirmation")
  },
  {
    name: "delete-account-verification-email",
    title: "Delete Account Verification Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/delete-account-verification")
  },
  {
    name: "email-changed-email",
    title: "Email Changed Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/email-changed")
  },
  {
    name: "password-changed-email",
    title: "Password Changed Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/password-changed")
  },
  {
    name: "new-device-email",
    title: "New Device Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/new-device")
  },
  {
    name: "organization-invitation-email",
    title: "Organization Invitation Email",
    items: ["email-shared"],
    files: installedAuthFiles("email/organization-invitation")
  }
] satisfies readonly Item[]

const accountPrerequisites =
  "Configure the Better Auth client and server in your app."

const items: readonly Item[] = [
  ...emailItems,
  {
    name: "siwe",
    title: "Sign In With Ethereum",
    description: "Includes viem for the server-side SIWE configuration.",
    dependencies: ["viem@2.38.6"],
    items: ["siwe-shared"],
    files: []
  },
  {
    name: "siwe-shared",
    title: "Shared SIWE components",
    description: `Editable wallet sign-in and optional wallet account management. ${accountPrerequisites}`,
    dependencies: kit,
    items: ["card", "button"],
    files: installedAuthFiles(
      "siwe-plugin",
      "sign-in-ethereum",
      "siwe/sign-in-ethereum-button",
      "siwe/wallet-accounts",
      "siwe/wallet-dialog"
    )
  },
  {
    name: "one-tap-shared",
    title: "Shared One Tap subscription",
    description: accountPrerequisites,
    dependencies: kit,
    items: [],
    files: installedAuthFiles("one-tap")
  },
  {
    name: "one-tap",
    title: "One Tap",
    items: ["sign-in", "sign-up"],
    files: []
  },
  {
    name: "email-otp",
    title: "Email OTP",
    description: accountPrerequisites,
    items: [
      "siwe-shared",
      "account-settings",
      passwordStrengthMeter,
      "security-settings-shared",
      "verify-email-otp",
      "sign-up"
    ],
    files: installedAuthFiles(
      "email-otp-plugin",
      "email-otp/change-email-otp",
      "email-otp/change-email-otp-commands",
      "email-otp/change-email-otp-definition",
      "email-otp/change-email-otp-view",
      "email-otp/email-otp",
      "email-otp/email-otp-entry-definition",
      "email-otp/email-otp-entry-view",
      "email-otp/email-recovery-continuation",
      "email-otp/email-recovery-fields",
      "email-otp/forgot-password-otp",
      "email-otp/reset-password-otp",
      "email-otp/set-password-otp",
      "email-otp/set-password-otp-commands",
      "email-otp/signup-otp-offer",
      "email-otp/verify-email-otp",
      "email-otp/verify-email-otp-continuation",
      "email-otp/verify-email-otp-definition",
      "email-otp/verify-email-otp-view"
    )
  },
  {
    name: "multi-session",
    title: "Multi Session",
    description: accountPrerequisites,
    items: ["account-settings", "user-button"],
    files: installedAuthFiles(
      "multi-session-plugin",
      "multi-session/client",
      "multi-session/manage-accounts",
      "multi-session/read",
      "multi-session/switch-account-submenu"
    )
  },
  {
    name: "theme",
    title: "Theme",
    description: accountPrerequisites,
    items: ["account-settings", "user-button"],
    files: installedAuthFiles("theme-plugin", "theme/appearance")
  },
  {
    name: "cn",
    title: "Tailwind class merging",
    dependencies: ["tailwind-merge@3.4.0"],
    files: [["lib/cn.ts", "src/lib/cn.ts", "src/components/lib/cn.ts"]]
  },
  ...Array.map(primitives, (name): Item => ({
    name,
    title: name[0]?.toUpperCase() + name.slice(1),
    type: "registry:ui",
    dependencies: kit,
    items: ["cn"],
    files: [
      [`ui/${name}.ts`, `src/ui/${name}.ts`, `src/components/ui/${name}.ts`]
    ]
  })),
  {
    name: "nova",
    title: "Nova theme",
    type: "registry:style",
    files: [
      ["theme/tokens.css", "src/styles/registry/tokens.css"],
      ["theme/nova.css", "src/styles/registry/nova.css"]
    ]
  },
  {
    name: "card",
    title: "Card",
    type: "registry:ui",
    dependencies: kit,
    files: [["ui/card.ts", "src/components/ui/card.ts"]]
  },
  {
    name: "toaster",
    title: "Toaster",
    type: "registry:ui",
    dependencies: kit,
    items: ["nova", "cn"],
    files: [
      toasterFile,
      [
        "ui/toast-visual.ts",
        "src/ui/toast.ts",
        "src/components/ui/toast-visual.ts"
      ]
    ]
  },
  {
    name: "error-toaster",
    title: "ErrorToaster",
    items: ["toaster"],
    files: [["auth/error-toaster.ts", "src/components/auth/error-toaster.ts"]]
  },
  {
    name: "sign-in",
    title: "Sign In",
    dependencies: kit,
    items: [
      "nova",
      "card",
      ...primitives,
      "anonymous",
      "passkey",
      "siwe-shared",
      "last-used-badge",
      "one-tap-shared"
    ],
    files: [
      ...installedAuthFiles("sign-in", "sign-in-with-username"),
      ["auth/sign-in.css", "src/components/auth/sign-in.css"],
      ...Array.map(
        signInRoles,
        (role) =>
          [
            `auth/sign-in/${role}.ts`,
            `src/components/auth/sign-in/${role}.ts`
          ] as const
      )
    ]
  },
  {
    name: "auth-view",
    title: "Auth",
    items: ["sign-in"],
    files: [["auth/auth.ts", "src/components/auth/auth.ts"]]
  },
  {
    name: "auth-with-sign-up",
    title: "Auth with Sign Up",
    items: ["auth-view", "sign-up"],
    files: [
      ["auth/auth-with-sign-up.ts", "src/components/auth/auth-with-sign-up.ts"]
    ]
  },
  {
    name: passwordStrengthMeter,
    title: "Password Strength Meter",
    files: [
      [
        "auth/password-strength-meter.ts",
        "src/components/auth/password-strength-meter.ts"
      ]
    ]
  },
  {
    name: "sign-up",
    title: "Sign Up",
    items: [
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
    files: [
      ["auth/sign-up.ts", "src/components/auth/sign-up.ts"],
      ...Array.map(
        signUpRoles,
        (role) =>
          [
            `auth/sign-up/${role}.ts`,
            `src/components/auth/sign-up/${role}.ts`
          ] as const
      )
    ]
  },
  {
    name: "sign-out",
    title: "Sign Out",
    files: [["auth/sign-out.ts", "src/components/auth/sign-out.ts"]]
  },
  {
    name: "auth-redirect",
    title: "Auth Redirect",
    files: [["auth/auth-redirect.ts", "src/components/auth/auth-redirect.ts"]]
  },
  {
    name: "forgot-password",
    title: "ForgotPassword",
    items: ["nova", "card", "field", "input", "button", "reset-link-sent"],
    files: [
      ["auth/forgot-password.ts", "src/components/auth/forgot-password.ts"]
    ]
  },
  {
    name: "reset-link-sent",
    title: "ResetLinkSent",
    items: ["nova", "card", "button"],
    files: [
      ["auth/reset-link-sent.ts", "src/components/auth/reset-link-sent.ts"]
    ]
  },
  {
    name: "reset-password",
    title: "ResetPassword",
    items: ["nova", "card", "field", "input", "button"],
    files: [["auth/reset-password.ts", "src/components/auth/reset-password.ts"]]
  },
  {
    name: "verify-email",
    title: "Verify Email",
    description: "Configure the Better Auth client and server in your app.",
    items: ["nova", "card", "button"],
    files: [["auth/verify-email.ts", "src/components/auth/verify-email.ts"]]
  },
  {
    name: "verify-email-otp",
    title: "Verify Email OTP",
    items: ["nova", "card", "input", "button"],
    files: [
      ["auth/verify-email-otp.ts", "src/components/auth/verify-email-otp.ts"]
    ]
  },
  {
    name: "verify-email-link",
    title: "Verify Email Link",
    items: ["nova", "card", "button"],
    files: [
      ["auth/verify-email-link.ts", "src/components/auth/verify-email-link.ts"]
    ]
  },
  {
    name: "password-recovery-otp",
    title: "Password Recovery OTP",
    items: ["nova", "card", "field", "input", "button"],
    files: [
      [
        "auth/password-recovery-otp.ts",
        "src/components/auth/password-recovery-otp.ts"
      ]
    ]
  },
  {
    name: "account-settings-shared",
    title: "Shared account settings runtime",
    dependencies: kit,
    items: ["nova", "card", "button", "username-field"],
    files: installedSettingsFiles([
      "init",
      "read-account",
      "shared-definition",
      "shared-update",
      "shared-view",
      "styles"
    ])
  },
  {
    name: "user-profile",
    title: "User Profile",
    description: accountPrerequisites,
    items: ["account-settings-shared", "user-avatar"],
    files: installedSettingsFiles([
      "user-profile",
      "profile",
      "profile-update",
      "avatar-command",
      "action-menu"
    ])
  },
  {
    name: "change-email",
    title: "Change Email",
    description: accountPrerequisites,
    items: ["account-settings-shared"],
    files: installedSettingsFiles([
      "change-email-component",
      "change-email",
      "email-update"
    ])
  },
  {
    name: "account-settings",
    title: "Account Settings",
    description: accountPrerequisites,
    dependencies: kit,
    items: [
      "nova",
      "card",
      "button",
      "input",
      "user-avatar",
      "user-view",
      "user-profile",
      "change-email"
    ],
    files: installedSettingsFiles(accountSettingsFiles)
  },
  {
    name: "settings",
    title: "Settings",
    description: accountPrerequisites,
    items: ["account-settings"],
    files: installedSettingsFiles(["settings"])
  },
  {
    name: "security-settings-shared",
    title: "Security component support",
    description: accountPrerequisites,
    items: ["nova", "card", "button"],
    files: [
      ...installedSecurityFiles(["commands", "configuration", "presentation"]),
      ...installedSettingsFiles(["security-live-layer"])
    ]
  },
  {
    name: "change-password",
    title: "Change Password",
    description: accountPrerequisites,
    items: ["security-settings-shared", passwordStrengthMeter],
    files: installedSecurityFiles(["change-password", "password-validation"])
  },
  {
    name: "linked-accounts",
    title: "Linked Accounts",
    description: accountPrerequisites,
    items: ["security-settings-shared"],
    files: installedSecurityFiles(["linked-accounts"])
  },
  {
    name: "active-sessions",
    title: "Active Sessions",
    description: accountPrerequisites,
    items: ["security-settings-shared"],
    files: installedSecurityFiles(["active-sessions"])
  },
  {
    name: "delete-user",
    title: "Delete User",
    description: accountPrerequisites,
    dependencies: ["better-auth@1.7.30", ...kit],
    items: ["security-settings-shared"],
    files: installedAuthFiles(
      "delete-user-plugin",
      "security-delete-account/danger-zone",
      "security-delete-account/delete-account",
      "security-delete-account/delete-form"
    )
  },
  {
    name: "security-settings",
    title: "Security Settings",
    description: accountPrerequisites,
    items: [
      "change-password",
      "linked-accounts",
      "active-sessions",
      "passkey",
      "delete-user"
    ],
    files: installedSecurityFiles(["security-settings"])
  },
  ...organizationItems,
  {
    name: "oauth-provider",
    title: "OAuth Provider",
    description:
      "OAuth consent, account selection, sign-up and client management.",
    dependencies: [
      "@better-auth/oauth-provider@1.7.30",
      "better-auth@1.7.30",
      ...kit
    ],
    items: ["sign-up", "card", "button"],
    files: installedAuthFiles(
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
  },
  {
    name: "agent-auth",
    title: "Agent Auth",
    description:
      "Capability approval and grant revocation UI for Better Auth Agent Auth.",
    dependencies: ["better-auth@1.7.30", ...kit],
    items: ["card", "button"],
    files: installedAuthFiles(
      "agent-auth-plugin",
      "agent-auth/agent-approval",
      "agent-auth/approval/card",
      "agent-auth/approval-route",
      "agent-auth/agent-authorizations",
      "agent-auth/grants/definition",
      "agent-auth/grants/view"
    )
  },
  {
    name: "admin",
    title: "Admin",
    description:
      "Admin users view and stop-impersonating menu action for a configured Better Auth client.",
    dependencies: ["better-auth@1.7.30", ...kit],
    items: ["user-button", "button"],
    files: installedAuthFiles(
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
  },
  {
    name: "api-key",
    title: "API Key",
    description:
      "Editable personal and organization API key management for a configured Better Auth client.",
    dependencies: ["@better-auth/api-key@1.7.30", "better-auth@1.7.30", ...kit],
    items: ["card", "button"],
    files: installedAuthFiles(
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
  },
  {
    name: "passkey",
    title: "Passkey",
    description:
      "Editable passkey sign-in action and Security management card. Requires a passkey-enabled Better Auth server.",
    dependencies: ["@better-auth/passkey@1.7.30", "better-auth@1.7.30", ...kit],
    items: ["security-settings-shared"],
    files: installedAuthFiles(
      "passkey-plugin",
      "passkey/passkey-button",
      "passkey/button-runtime",
      "security-passkeys/passkeys",
      "security-passkeys/configured-card",
      "security-passkeys/client"
    )
  },
  {
    name: "magic-link",
    title: "Magic Link",
    description: `Editable magic-link request and confirmation views. ${accountPrerequisites}`,
    dependencies: ["uqr@0.1.3", ...kit],
    items: [
      "last-used-badge",
      "siwe-shared",
      "passkey",
      "nova",
      "card",
      "button",
      "input"
    ],
    files: installedAuthFiles(
      "magic-link-plugin",
      "magic-link/magic-link",
      "magic-link/magic-link-sent",
      "magic-link/magic-link-button"
    )
  },
  {
    name: "phone-number",
    title: "Phone Number",
    description: `Editable international phone field, code and password sign-in, password recovery, and verified account phone management. ${accountPrerequisites}`,
    items: [
      "siwe-shared",
      "nova",
      "card",
      "button",
      "input",
      passwordStrengthMeter
    ],
    files: installedAuthFiles(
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
  },
  {
    name: "billing",
    title: "Billing",
    description: `Editable personal and organization billing settings. Supply a Core BillingAdapter. ${accountPrerequisites}`,
    items: ["card", "button"],
    files: installedAuthFiles(
      "billing-plugin",
      "billing/commands",
      "billing/billing-settings"
    )
  },
  {
    name: "captcha",
    title: "Captcha",
    description: `Opt-in email sign-in challenge with a scoped provider mount and single-use response. ${accountPrerequisites}`,
    items: ["sign-in"],
    files: installedAuthFiles("captcha-plugin")
  },
  {
    name: "dash",
    title: "Dash Activity",
    description: `Editable personal, organization and administrative audit feeds. Requires @better-auth/infra. ${accountPrerequisites}`,
    items: ["card", "button"],
    files: installedAuthFiles("dash-plugin", "dash/commands", "dash/activity")
  },
  {
    name: "sso",
    title: "Single Sign-On",
    description: `Email-first sign-in and organization provider and domain management. ${accountPrerequisites}`,
    dependencies: [
      "@better-auth/sso@1.7.30",
      "@tanstack/query-core@5.101.4",
      "better-auth@1.7.30",
      ...kit
    ],
    items: ["sign-in"],
    files: installedAuthFiles(
      "sso-plugin",
      "sso/discovery",
      "sso/email-first-sign-in",
      "sso/providers",
      "sso/organization-sso-providers"
    )
  },
  {
    name: "device-authorization",
    title: "Device Authorization",
    description: `Editable browser verification and explicit approval or denial. ${accountPrerequisites}`,
    items: ["card", "button"],
    files: installedAuthFiles(
      "device-authorization-plugin",
      "device-authorization/commands",
      "device-authorization/device-authorization"
    )
  },
  {
    name: "anonymous",
    title: "Anonymous",
    items: ["button"],
    files: installedAuthFiles("anonymous-plugin", "anonymous/anonymous-button")
  },
  {
    name: "last-used-badge",
    title: "Last Used Badge",
    items: [],
    files: installedAuthFiles("last-used-badge")
  },
  {
    name: "last-login-method",
    title: "Last Login Method",
    description: "Mark the last used sign-in method with a localized badge.",
    items: ["sign-in"],
    files: installedAuthFiles("last-login-method-plugin")
  },
  {
    name: "username-field",
    title: "Username Field",
    items: [],
    files: installedAuthFiles("username-field", "username-field-availability")
  },
  {
    name: "username-plugin",
    title: "Username Plugin",
    items: ["auth-view", "username-field"],
    files: installedAuthFiles("username-plugin")
  },
  ...twoFactorItems,
  {
    name: "user-avatar",
    title: "UserAvatar",
    dependencies: kit,
    items: ["nova"],
    files: [["user/user-avatar.ts", "src/components/user/user-avatar.ts"]]
  },
  {
    name: "user-button",
    title: "UserButton",
    items: ["user-avatar", "user-view"],
    files: [["user/user-button.ts", "src/components/user/user-button.ts"]]
  },
  {
    name: "user-view",
    title: "UserView",
    items: ["user-avatar"],
    files: [["user/user-view.ts", "src/components/user/user-view.ts"]]
  }
]

async function writeRegistry(
  entries: readonly Item[],
  {
    destinations,
    address,
    projectImports
  }: {
    readonly destinations: readonly (URL | string)[]
    readonly address: (name: string) => string
    readonly projectImports?: typeof projectLegacyImports
  }
) {
  await Promise.all(
    Array.map(destinations, (directory) =>
      mkdir(directory, { recursive: true })
    )
  )
  for (const item of entries) {
    const files = await Promise.all(
      Array.map(item.files, async ([path, source, legacyTarget = source]) => {
        const content = await readFile(new URL(source, example), "utf8")
        const target = projectImports ? legacyTarget : source
        return {
          path,
          type: "registry:file",
          target: `~/${target}`,
          content:
            projectImports && source.endsWith(".ts")
              ? projectImports(content, { target })
              : content
        }
      })
    )
    const dependencies = new Set<string>(item.dependencies)
    const usesSdk = files.some(({ content }) =>
      /["']@better-auth-ui\/effect-ui["']/u.test(content)
    )
    if (
      usesSdk ||
      files.some(({ content }) =>
        /["']@better-auth-ui\/core(?:\/|["'])/u.test(content)
      )
    ) {
      dependencies.add("@better-auth-ui/core@1.7.35")
    }
    if (usesSdk) {
      dependencies.add("@better-auth-ui/effect-ui@^1.7.35")
      dependencies.add("effect@4.2.0")
    }
    const content = `${JSON.stringify(
      {
        $schema: "https://ui.shadcn.com/schema/registry-item.json",
        name: item.name,
        type: item.type ?? "registry:component",
        title: item.title,
        description: item.description,
        dependencies: dependencies.size > 0 ? [...dependencies] : undefined,
        registryDependencies: item.items && Array.map(item.items, address),
        files
      },
      null,
      2
    )}\n`
    await Promise.all(
      Array.map(destinations, (directory) =>
        writeFile(
          typeof directory === "string"
            ? join(directory, `${item.name}.json`)
            : new URL(`${item.name}.json`, directory),
          content
        )
      )
    )
  }
}

const directDependencies = new Map<string, readonly string[]>([
  ...Array.map(emailItems, (item) => [item.name, item.items] as const),
  [
    "sign-in",
    [
      "nova",
      "card",
      ...Array.map(primitives, (name) => `@effectcn/${name}`),
      "anonymous",
      "passkey",
      "siwe-shared",
      "last-used-badge",
      "one-tap-shared"
    ]
  ],
  ["auth-view", ["sign-in"]],
  ["username-plugin", ["auth-view", "username-field"]],
  ["last-login-method", ["sign-in"]],
  ["last-used-badge", []],
  ["username-field", []],
  ["one-tap-shared", []],
  ["siwe", ["siwe-shared"]],
  ["siwe-shared", ["card", "@effectcn/button"]],
  ["anonymous", ["@effectcn/button"]],
  ["billing", ["card", "@effectcn/button"]],
  ["captcha", ["sign-in"]],
  ["dash", ["card", "@effectcn/button"]],
  ["sso", ["sign-in"]],
  ["device-authorization", ["card", "@effectcn/button"]],
  ["admin", ["user-button", "@effectcn/button"]],
  ["multi-session", ["account-settings", "user-button"]],
  ["agent-auth", ["card", "@effectcn/button"]],
  ["oauth-provider", ["sign-up", "card", "@effectcn/button"]],
  ["api-key", ["card", "@effectcn/button"]],
  ["delete-user", ["security-settings-shared"]],
  ["passkey", ["security-settings-shared"]],
  [
    "magic-link",
    [
      "last-used-badge",
      "siwe-shared",
      "passkey",
      "nova",
      "card",
      "@effectcn/button",
      "@effectcn/input"
    ]
  ],
  [
    "phone-number",
    [
      "siwe-shared",
      "nova",
      "card",
      "@effectcn/button",
      "@effectcn/input",
      passwordStrengthMeter
    ]
  ],
  ["auth-with-sign-up", ["auth-view", "sign-up"]],
  [
    "sign-up",
    [
      "nova",
      "card",
      "@effectcn/field",
      "@effectcn/input",
      "@effectcn/button",
      passwordStrengthMeter,
      "username-field",
      "anonymous",
      "one-tap-shared"
    ]
  ],
  ["verify-email", ["nova", "card", "@effectcn/button"]],
  ["verify-email-otp", ["nova", "card", "@effectcn/input", "@effectcn/button"]],
  [
    "account-settings",
    [
      "nova",
      "card",
      "@effectcn/button",
      "@effectcn/input",
      "user-avatar",
      "user-view",
      "user-profile",
      "change-email"
    ]
  ],
  ["security-settings-shared", ["nova", "card", "@effectcn/button"]],
  ["change-password", ["security-settings-shared", passwordStrengthMeter]],
  ["active-sessions", ["security-settings-shared"]],
  ["linked-accounts", ["security-settings-shared"]],
  [
    "security-settings",
    [
      "change-password",
      "linked-accounts",
      "active-sessions",
      "passkey",
      "delete-user"
    ]
  ],
  [
    "account-settings-shared",
    ["nova", "card", "@effectcn/button", "username-field"]
  ],
  ["user-profile", ["account-settings-shared", "user-avatar"]],
  ["change-email", ["account-settings-shared"]],
  ["settings", ["account-settings"]],
  ...Array.map(
    [...organizationItems, ...twoFactorItems],
    ({ name, items: dependencies }) =>
      [
        name,
        Array.map(dependencies, (dependency) =>
          dependency === "button" ||
          dependency === "input" ||
          dependency === "separator"
            ? `@effectcn/${dependency}`
            : dependency
        )
      ] as const
  ),
  ["toaster", ["nova", "@effectcn/toast"]],
  ["error-toaster", ["toaster"]]
])
const directItems = pipe(
  items,
  Array.map((item) =>
    Option.map(
      Option.fromUndefinedOr(directDependencies.get(item.name)),
      (dependencies) => ({
        ...item,
        items: dependencies,
        files: item.name === "toaster" ? [toasterFile] : item.files
      })
    )
  ),
  Array.getSomes
)

const canonicalAddress = (name: string) =>
  `https://better-auth-ui.com/r/effectcn/${name}.json`

const directAddress = (name: string) => {
  if (name.startsWith("@effectcn/")) {
    return name
  }

  if (local !== undefined) return itemAddress(name)
  return directDependencies.has(name)
    ? `https://better-auth-ui.com/r/styles/effectcn/${name}.json`
    : canonicalAddress(name)
}

if (!values.effectcn) {
  await writeRegistry(items, {
    destinations: legacyDestinations,
    address: itemAddress,
    projectImports: projectLegacyImports
  })
}
if (local === undefined) {
  await writeRegistry(items, {
    destinations: [new URL("effectcn/", docs)],
    address: canonicalAddress,
    projectImports: projectLegacyImports
  })
  await writeRegistry(items, {
    destinations: [new URL("effect-cn/", docs)],
    address: (name) => `https://better-auth-ui.com/r/effect-cn/${name}.json`,
    projectImports: projectLegacyImports
  })
  await writeRegistry(items, {
    destinations: [
      new URL("effectcn/namespace/", docs),
      new URL("effect-cn/namespace/", docs),
      new URL("effect-ui-kit/namespace/", docs)
    ],
    address: (name) => `@better-auth-ui/${name}`,
    projectImports: projectLegacyImports
  })
  await writeRegistry(directItems, {
    destinations: [new URL("styles/effectcn/", docs)],
    address: directAddress
  })
} else if (values.effectcn) {
  const leafNames = new Set(
    Array.flatMap(directItems, ({ items: dependencies }) =>
      Array.filter(
        dependencies,
        (name) =>
          !name.startsWith("@effectcn/") && !directDependencies.has(name)
      )
    )
  )
  const leaves = Array.filter(items, ({ name }) => leafNames.has(name))
  await writeRegistry(leaves, {
    destinations: [local],
    address: itemAddress,
    projectImports: projectLegacyImports
  })
  await writeRegistry(directItems, {
    destinations: [local],
    address: directAddress
  })
}
