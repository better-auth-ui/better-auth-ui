import example from "./package.json" with { type: "json" }

export type SolidRegistryFile = {
  path: `src/${string}`
  type: "registry:component" | "registry:lib" | "registry:file" | "registry:ui"
}

export type SolidRegistryItem = {
  name: string
  type: "registry:component" | "registry:item" | "registry:lib"
  title: string
  description: string
  dependencies: string[]
  registryDependencies: string[]
  files: SolidRegistryFile[]
}

export type SolidRegistryManifest = {
  name: string
  namespace: "solid"
  homepage: string
  items: SolidRegistryItem[]
}

const solidDependencies = [
  "@better-auth-ui/solid@latest",
  "@better-auth-ui/core@latest",
  "@tanstack/solid-form",
  "@tanstack/solid-query",
  "@tanstack/solid-router",
  "better-auth",
  "lucide-solid",
  `solid-sonner@${example.dependencies["solid-sonner"]}`,
  "solid-js"
]

const zaidanUiDependencies = [
  "@corvu/calendar",
  "@corvu/otp-field",
  `@kobalte/core@${example.dependencies["@kobalte/core"]}`,
  "class-variance-authority",
  "cn",
  "date-fns"
]

const solidAuthDependencies = [...solidDependencies, ...zaidanUiDependencies]

const betterAuthSolidRegistryDependency = (name: string) =>
  `https://better-auth-ui.com/r/solid/${name}.json`

const zaidanStyleSetupRegistryDependencies = [
  "@zaidan/font-inter",
  "@zaidan/neutral",
  "@zaidan/style-mira"
]

const zaidanThemeUiRegistryDependencies = [
  ...zaidanStyleSetupRegistryDependencies,
  "@zaidan/card",
  "@zaidan/dropdown-menu",
  "@zaidan/field",
  "@zaidan/radio-group",
  "@zaidan/tabs"
]

const zaidanUiRegistryDependencies = [
  "@zaidan/alert",
  "@zaidan/alert-dialog",
  "@zaidan/avatar",
  "@zaidan/badge",
  "@zaidan/button",
  "@zaidan/calendar",
  "@zaidan/card",
  "@zaidan/checkbox",
  "@zaidan/combobox",
  "@zaidan/dialog",
  "@zaidan/dropdown-menu",
  "@zaidan/empty",
  "@zaidan/field",
  "@zaidan/input-group",
  "@zaidan/input-otp",
  "@zaidan/input",
  "@zaidan/item",
  "@zaidan/label",
  "@zaidan/native-select",
  "@zaidan/popover",
  "@zaidan/radio-group",
  "@zaidan/select",
  "@zaidan/separator",
  "@zaidan/skeleton",
  "@zaidan/slider",
  "@zaidan/toast",
  "@zaidan/spinner",
  "@zaidan/switch",
  "@zaidan/table",
  "@zaidan/tabs",
  "@zaidan/textarea"
]

const solidEmailDependencies = [
  "@better-auth-ui/solid@latest",
  "@better-auth-ui/core@latest",
  "@solidjs-email/main",
  "solid-js"
]

const componentFile = (path: SolidRegistryFile["path"]) =>
  ({ path, type: "registry:component" }) satisfies SolidRegistryFile

const libFile = (path: SolidRegistryFile["path"]) =>
  ({ path, type: "registry:lib" }) satisfies SolidRegistryFile

const zaidanFormSupportFiles = [
  componentFile("src/components/auth/auth-form.tsx"),
  componentFile("src/components/auth/additional-field.tsx")
] satisfies SolidRegistryFile[]

const zaidanInteractiveSupportFiles = zaidanFormSupportFiles

const reauthenticationFiles = [
  componentFile("src/components/auth/reauthentication.tsx")
] satisfies SolidRegistryFile[]

/** Every form that picks a new password renders the strength meter. */
const passwordStrengthFiles = [
  componentFile("src/components/auth/password-strength-meter.tsx")
] satisfies SolidRegistryFile[]

const emailFiles = (path: SolidRegistryFile["path"]) => [
  componentFile(path),
  componentFile("src/components/auth/email/email-styles.tsx")
]

const item = ({
  dependencies = solidAuthDependencies,
  files,
  registryDependencies = [betterAuthSolidRegistryDependency("auth-provider")],
  ...definition
}: Omit<SolidRegistryItem, "dependencies" | "registryDependencies"> & {
  dependencies?: string[]
  registryDependencies?: string[]
}) =>
  ({
    ...definition,
    dependencies,
    registryDependencies,
    files
  }) satisfies SolidRegistryItem

const solidRegistryBaseManifest = {
  name: "better-auth-ui-solid",
  namespace: "solid",
  homepage: "https://better-auth-ui.com",
  items: [
    item({
      name: "auth-provider",
      type: "registry:component",
      title: "Solid Auth Provider",
      description:
        "Solid provider wrapper for Better Auth UI using Solid Query and the Solid package surface.",
      registryDependencies: [
        ...zaidanStyleSetupRegistryDependencies,
        ...zaidanUiRegistryDependencies
      ],
      files: [
        componentFile("src/components/auth/auth-provider.tsx"),
        componentFile("src/components/auth/error-toaster.tsx"),
        libFile("src/lib/theme.ts")
      ]
    }),
    item({
      name: "additional-field",
      type: "registry:component",
      title: "Solid Additional Field",
      description:
        "Additional field renderer used by Solid sign-up and profile surfaces.",
      files: [...zaidanFormSupportFiles]
    }),
    item({
      name: "sign-in",
      type: "registry:component",
      title: "Solid Sign In",
      description:
        "Solid sign-in surface with email/password, username, and provider button support.",
      files: [
        componentFile("src/components/auth/sign-in.tsx"),
        ...reauthenticationFiles,
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        libFile("src/lib/auth/two-factor-methods.ts"),
        componentFile("src/components/auth/username/sign-in-username.tsx"),
        componentFile("src/components/auth/sign-in-path.ts"),
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile("src/components/auth/provider-buttons.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "anonymous",
      type: "registry:component",
      title: "Solid Anonymous",
      description:
        "Adds a Continue as guest button backed by Better Auth's anonymous plugin.",
      files: [
        libFile("src/lib/auth/anonymous-plugin.ts"),
        componentFile("src/components/auth/anonymous/anonymous-button.tsx")
      ]
    }),
    item({
      name: "last-login-method",
      type: "registry:component",
      title: "Solid Last Login Method",
      description:
        "Adds a localized last-used indicator to email and social sign-in methods tracked by Better Auth.",
      registryDependencies: [betterAuthSolidRegistryDependency("sign-in")],
      files: [libFile("src/lib/auth/last-login-method-plugin.ts")]
    }),
    item({
      name: "one-tap",
      type: "registry:item",
      title: "Solid Google One Tap",
      description:
        "Updates the authentication surfaces with the headless prompt slot used by the Google One Tap UI plugin.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("sign-in"),
        betterAuthSolidRegistryDependency("sign-up")
      ],
      files: []
    }),
    item({
      name: "sign-up",
      type: "registry:component",
      title: "Solid Sign Up",
      description:
        "Solid sign-up component using the Solid email sign-up mutation options.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("additional-field")
      ],
      files: [
        componentFile("src/components/auth/sign-up.tsx"),
        ...passwordStrengthFiles,
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile("src/components/auth/provider-buttons.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "email-otp",
      type: "registry:component",
      title: "Solid Email OTP",
      description:
        "Solid/Zaidan passwordless sign-in with an emailed code, plus code-based email verification, password reset, and email change views.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("account-settings"),
        "@zaidan/tooltip"
      ],
      files: [
        libFile("src/lib/auth/email-otp-plugin.ts"),
        ...reauthenticationFiles,
        libFile("src/lib/auth/use-resend-cooldown.ts"),
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        libFile("src/lib/auth/two-factor-methods.ts"),
        componentFile("src/components/auth/otp-field.tsx"),
        componentFile("src/components/auth/email-otp/email-otp.tsx"),
        componentFile("src/components/auth/email-otp/email-otp-button.tsx"),
        componentFile("src/components/auth/email-otp/verify-email-otp.tsx"),
        componentFile("src/components/auth/email-otp/forgot-password-otp.tsx"),
        componentFile("src/components/auth/email-otp/reset-password-otp.tsx"),
        ...passwordStrengthFiles,
        componentFile("src/components/auth/email-otp/change-email-otp.tsx"),
        componentFile("src/components/auth/open-email-button.tsx"),
        componentFile("src/components/auth/provider-buttons.tsx"),
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        componentFile("src/components/auth/sign-in-path.ts"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "phone-number",
      type: "registry:component",
      title: "Solid Phone Number",
      description:
        "Solid/Zaidan phone verification-code and password sign-in, password recovery, and verified phone-number management.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("account-settings"),
        "@zaidan/alert-dialog",
        "@zaidan/native-select"
      ],
      files: [
        libFile("src/lib/auth/phone-number-plugin.ts"),
        ...reauthenticationFiles,
        libFile("src/lib/auth/use-resend-cooldown.ts"),
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        componentFile("src/components/auth/otp-field.tsx"),
        componentFile("src/components/auth/phone-number/phone-number.tsx"),
        componentFile(
          "src/components/auth/phone-number/international-phone-field.tsx"
        ),
        componentFile(
          "src/components/auth/phone-number/phone-number-button.tsx"
        ),
        componentFile(
          "src/components/auth/phone-number/forgot-phone-number-password.tsx"
        ),
        componentFile(
          "src/components/auth/phone-number/reset-phone-number-password.tsx"
        ),
        ...passwordStrengthFiles,
        componentFile(
          "src/components/auth/phone-number/change-phone-number.tsx"
        ),
        componentFile(
          "src/components/auth/phone-number/remove-phone-number-dialog.tsx"
        ),
        componentFile("src/components/auth/provider-buttons.tsx"),
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        componentFile("src/components/auth/sign-in-path.ts"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "magic-link",
      type: "registry:component",
      title: "Solid Magic Link",
      description:
        "Solid/Zaidan passwordless magic-link sign-in view, toggle button, and UI plugin factory.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        "@zaidan/tooltip"
      ],
      files: [
        libFile("src/lib/auth/magic-link-plugin.ts"),
        ...reauthenticationFiles,
        componentFile("src/components/auth/magic-link.tsx"),
        componentFile("src/components/auth/magic-link-sent.tsx"),
        componentFile("src/components/auth/magic-link-button.tsx"),
        componentFile("src/components/auth/open-email-button.tsx"),
        componentFile("src/components/auth/provider-buttons.tsx"),
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        componentFile("src/components/auth/sign-in-path.ts"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "oauth-provider",
      type: "registry:component",
      title: "Solid OAuth Provider",
      description:
        "Solid/Zaidan consent view, prompt=create sign-up continuation, account chooser, and connected applications card for Better Auth OAuth Provider authorization requests.",
      dependencies: [...solidAuthDependencies, "@better-auth/oauth-provider"],
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("organization"),
        betterAuthSolidRegistryDependency("sign-up")
      ],
      files: [
        libFile("src/lib/auth/oauth-provider-plugin.tsx"),
        componentFile("src/components/auth/oauth-provider/oauth-clients.tsx"),
        componentFile("src/components/auth/oauth-provider/oauth-consent.tsx"),
        componentFile("src/components/auth/oauth-provider/oauth-sign-up.tsx"),
        componentFile(
          "src/components/auth/oauth-provider/oauth-select-account.tsx"
        ),
        componentFile(
          "src/components/auth/oauth-provider/authorized-applications.tsx"
        ),
        componentFile(
          "src/components/auth/oauth-provider/authorized-application.tsx"
        ),
        componentFile(
          "src/components/auth/oauth-provider/authorized-applications-empty.tsx"
        ),
        componentFile(
          "src/components/auth/oauth-provider/authorized-application-skeleton.tsx"
        ),
        componentFile(
          "src/components/auth/oauth-provider/remove-authorization-dialog.tsx"
        ),
        componentFile("src/components/auth/user/user-avatar.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "device-authorization",
      type: "registry:component",
      title: "Solid Device Authorization",
      description:
        "Solid/Zaidan code verification and approval view for Better Auth device authorization requests.",
      files: [
        libFile("src/lib/auth/device-authorization-plugin.ts"),
        componentFile(
          "src/components/auth/device-authorization/device-authorization.tsx"
        ),
        componentFile("src/components/auth/otp-field.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "siwe",
      type: "registry:component",
      title: "Solid Sign In With Ethereum",
      description:
        "Solid wallet sign-in button and linked-wallet management for Better Auth's SIWE plugin.",
      files: [
        libFile("src/lib/auth/siwe-plugin.ts"),
        componentFile("src/components/auth/siwe/sign-in-ethereum-button.tsx"),
        componentFile("src/components/auth/siwe/wallet-accounts.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "sso",
      type: "registry:component",
      title: "Solid SSO",
      description:
        "Solid email-first sign-in and organization provider management for Better Auth SSO.",
      dependencies: solidAuthDependencies,
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("sign-in")
      ],
      files: [
        libFile("src/lib/auth/sso-plugin.tsx"),
        ...reauthenticationFiles,
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        libFile("src/lib/auth/two-factor-methods.ts"),
        componentFile("src/components/auth/sso/email-first-sign-in.tsx"),
        componentFile("src/components/auth/sso/organization-sso-providers.tsx"),
        componentFile("src/components/auth/sso/sso-domain-verification.tsx"),
        componentFile("src/components/auth/sso/sso-provider-setup.tsx"),
        componentFile("src/components/auth/provider-button.tsx"),
        componentFile("src/components/auth/provider-buttons.tsx"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "billing",
      type: "registry:component",
      title: "Solid Billing",
      description:
        "Solid provider-agnostic billing settings: plans, subscription state, seats, and usage.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("organization")
      ],
      files: [
        libFile("src/lib/auth/billing-plugin.tsx"),
        componentFile("src/components/auth/billing/billing-settings.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "dash",
      type: "registry:component",
      title: "Solid Dash Activity",
      description:
        "Filtered Solid personal and organization audit logs, plus an administrator view across organizations the current administrator can manage, backed by Better Auth Infrastructure Dash.",
      dependencies: [
        ...solidAuthDependencies,
        "@better-auth/infra@latest",
        "@tanstack/solid-pacer",
        "@tanstack/solid-store",
        "@tanstack/solid-table"
      ],
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("organization")
      ],
      files: [
        libFile("src/lib/auth/dash-plugin.tsx"),
        componentFile("src/components/auth/server-table-state.ts"),
        componentFile("src/components/auth/dash/activity.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "agent-auth",
      type: "registry:component",
      title: "Solid Agent Auth",
      description:
        "Solid capability approval page and agent authorization management for Better Auth's agent-auth plugin.",
      files: [
        libFile("src/lib/auth/agent-auth-plugin.ts"),
        componentFile("src/components/auth/agent-auth/agent-approval.tsx"),
        componentFile(
          "src/components/auth/agent-auth/agent-authorizations.tsx"
        ),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "username",
      type: "registry:component",
      title: "Solid Username",
      description:
        "Solid username UI plugin, sign-in form, and username availability field.",
      files: [
        libFile("src/lib/auth/username-plugin.ts"),
        ...reauthenticationFiles,
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        libFile("src/lib/auth/two-factor-methods.ts"),
        componentFile("src/components/auth/username/sign-in-username.tsx"),
        componentFile("src/components/auth/username/username-field.tsx"),
        componentFile(
          "src/components/auth/last-login-method/last-used-badge.tsx"
        ),
        componentFile("src/components/auth/sign-in-path.ts"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "passkey",
      type: "registry:component",
      title: "Solid Passkey",
      description: "Solid passkey sign-in button and passkey management cards.",
      dependencies: [...solidAuthDependencies, "@better-auth/passkey"],
      files: [
        libFile("src/lib/auth/passkey-plugin.ts"),
        ...reauthenticationFiles,
        componentFile("src/components/auth/passkey/passkey-localization.ts"),
        componentFile("src/components/auth/passkey/passkey-button.tsx"),
        componentFile("src/components/auth/passkey/passkeys.tsx"),
        componentFile("src/components/auth/passkey/passkey.tsx"),
        componentFile("src/components/auth/passkey/passkeys-empty.tsx"),
        componentFile("src/components/auth/passkey/passkey-skeleton.tsx"),
        componentFile("src/components/auth/passkey/add-passkey-dialog.tsx"),
        componentFile("src/components/auth/passkey/delete-passkey-dialog.tsx"),
        componentFile("src/components/auth/passkey/rename-passkey-dialog.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "two-factor",
      type: "registry:component",
      title: "Solid Two-Factor",
      description:
        "Solid/Zaidan post-password challenge for authenticator, emailed, and backup codes, plus the settings card for enrollment and backup-code management.",
      registryDependencies: [betterAuthSolidRegistryDependency("sign-in")],
      files: [
        libFile("src/lib/auth/two-factor-plugin.ts"),
        libFile("src/lib/auth/use-resend-cooldown.ts"),
        libFile("src/lib/auth/use-sign-in-continuation.ts"),
        libFile("src/lib/auth/two-factor-methods.ts"),
        libFile("src/lib/auth/use-two-factor-password.ts"),
        componentFile("src/components/auth/otp-field.tsx"),
        componentFile(
          "src/components/auth/two-factor/two-factor-challenge.tsx"
        ),
        componentFile("src/components/auth/two-factor/two-factor-settings.tsx"),
        componentFile(
          "src/components/auth/two-factor/enable-two-factor-dialog.tsx"
        ),
        componentFile(
          "src/components/auth/two-factor/disable-two-factor-dialog.tsx"
        ),
        componentFile(
          "src/components/auth/two-factor/regenerate-backup-codes-dialog.tsx"
        ),
        componentFile("src/components/auth/two-factor/backup-codes.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "api-key",
      type: "registry:component",
      title: "Solid API Keys",
      description: "Solid API key management cards and dialogs.",
      dependencies: [
        ...solidAuthDependencies,
        "@better-auth/api-key",
        "@tanstack/solid-store",
        "@tanstack/solid-table"
      ],
      files: [
        libFile("src/lib/auth/api-key-plugin.ts"),
        componentFile("src/components/auth/server-table-state.ts"),
        componentFile("src/components/auth/api-key/api-keys.tsx"),
        componentFile("src/components/auth/api-key/api-key.tsx"),
        componentFile("src/components/auth/api-key/api-keys-empty.tsx"),
        componentFile("src/components/auth/api-key/organization-api-keys.tsx"),
        componentFile("src/components/auth/api-key/api-key-skeleton.tsx"),
        componentFile("src/components/auth/api-key/create-api-key-dialog.tsx"),
        componentFile("src/components/auth/api-key/delete-api-key-dialog.tsx"),
        componentFile("src/components/auth/api-key/edit-api-key-dialog.tsx"),
        componentFile("src/components/auth/api-key/new-api-key-dialog.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "forgot-password",
      type: "registry:component",
      title: "Solid Forgot Password",
      description:
        "Solid forgot-password component using the Solid password reset mutation options.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        "@zaidan/tooltip"
      ],
      files: [
        componentFile("src/components/auth/forgot-password.tsx"),
        componentFile("src/components/auth/reset-link-sent.tsx"),
        componentFile("src/components/auth/open-email-button.tsx"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "reset-password",
      type: "registry:component",
      title: "Solid Reset Password",
      description:
        "Solid reset-password component using the Solid password reset mutation options.",
      files: [
        componentFile("src/components/auth/reset-password.tsx"),
        ...passwordStrengthFiles,
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "verify-email",
      type: "registry:component",
      title: "Solid Verify Email",
      description:
        "Solid verify-email view with a button to open the user's email provider and a cooldown-limited resend button.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        "@zaidan/tooltip"
      ],
      files: [
        componentFile("src/components/auth/verify-email.tsx"),
        componentFile("src/components/auth/open-email-button.tsx"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "auth-redirect",
      type: "registry:component",
      title: "Solid Auth Redirect",
      description:
        "Solid session-aware redirect view that safely continues authenticated users to a same-origin target or sends them through sign in first.",
      dependencies: [...solidDependencies, "cn"],
      files: [componentFile("src/components/auth/auth-redirect.tsx")]
    }),
    item({
      name: "sign-out",
      type: "registry:component",
      title: "Solid Sign Out",
      description:
        "Solid sign-out component that ends the session and returns to sign in.",
      dependencies: [...solidDependencies, "cn"],
      files: [componentFile("src/components/auth/sign-out.tsx")]
    }),
    item({
      name: "auth",
      type: "registry:component",
      title: "Solid Auth",
      description:
        "Solid auth router surface that selects the active auth view.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("sign-in"),
        betterAuthSolidRegistryDependency("sign-up"),
        betterAuthSolidRegistryDependency("forgot-password"),
        betterAuthSolidRegistryDependency("reset-password"),
        betterAuthSolidRegistryDependency("verify-email"),
        betterAuthSolidRegistryDependency("auth-redirect"),
        betterAuthSolidRegistryDependency("sign-out")
      ],
      files: [
        componentFile("src/components/auth/auth.tsx"),
        componentFile("src/components/auth/auth-result.tsx")
      ]
    }),
    item({
      name: "user-button",
      type: "registry:component",
      title: "Solid User Button",
      description:
        "Solid user menu trigger with account, settings, plugin, and auth links.",
      registryDependencies: [betterAuthSolidRegistryDependency("user-view")],
      files: [
        componentFile("src/components/auth/user-button.tsx"),
        componentFile("src/components/auth/user/user-button.tsx"),
        componentFile("src/components/auth/user/user-avatar.tsx"),
        componentFile("src/components/auth/user/user-view.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "user-avatar",
      type: "registry:component",
      title: "Solid User Avatar",
      description: "Solid user avatar primitive for auth account surfaces.",
      files: [componentFile("src/components/auth/user/user-avatar.tsx")]
    }),
    item({
      name: "user-view",
      type: "registry:component",
      title: "Solid User View",
      description:
        "Solid user identity row used by account menus and profile surfaces.",
      registryDependencies: [betterAuthSolidRegistryDependency("user-avatar")],
      files: [
        componentFile("src/components/auth/user/user-view.tsx"),
        componentFile("src/components/auth/user/user-avatar.tsx")
      ]
    }),
    item({
      name: "user-profile",
      type: "registry:component",
      title: "Solid User Profile",
      description: "Solid user profile card for account settings.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("additional-field")
      ],
      files: [
        componentFile("src/components/auth/settings/account/user-profile.tsx"),
        componentFile("src/components/auth/settings/account/change-avatar.tsx"),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "account-settings",
      type: "registry:component",
      title: "Solid Account Settings",
      description:
        "Solid account settings with profile, email, and plugin account cards.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("user-profile"),
        betterAuthSolidRegistryDependency("change-email"),
        betterAuthSolidRegistryDependency("delete-user")
      ],
      files: [
        componentFile(
          "src/components/auth/settings/account/account-settings.tsx"
        ),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "security-settings",
      type: "registry:component",
      title: "Solid Security Settings",
      description:
        "Solid security settings tabs for sessions, linked accounts, passkeys, and API keys.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("active-sessions"),
        betterAuthSolidRegistryDependency("linked-accounts"),
        betterAuthSolidRegistryDependency("change-password"),
        betterAuthSolidRegistryDependency("delete-user"),
        betterAuthSolidRegistryDependency("passkey"),
        betterAuthSolidRegistryDependency("api-key")
      ],
      files: [
        componentFile(
          "src/components/auth/settings/security/security-settings.tsx"
        ),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        componentFile("src/components/auth/settings/shared/types.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "settings",
      type: "registry:component",
      title: "Solid Settings",
      description:
        "Solid settings shell combining account and security sections.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("account-settings"),
        betterAuthSolidRegistryDependency("security-settings")
      ],
      files: [
        componentFile("src/components/auth/settings/settings.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "active-sessions",
      type: "registry:component",
      title: "Solid Active Sessions",
      dependencies: [...solidAuthDependencies, "bowser"],
      description: "Solid active sessions management card.",
      files: [
        ...reauthenticationFiles,
        componentFile(
          "src/components/auth/settings/security/active-sessions.tsx"
        ),
        componentFile(
          "src/components/auth/settings/security/active-session.tsx"
        ),
        componentFile(
          "src/components/auth/settings/security/session-actions.tsx"
        ),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "linked-accounts",
      type: "registry:component",
      title: "Solid Linked Accounts",
      description: "Solid linked accounts management card.",
      files: [
        ...reauthenticationFiles,
        componentFile(
          "src/components/auth/settings/security/linked-accounts.tsx"
        ),
        componentFile(
          "src/components/auth/settings/security/linked-account.tsx"
        ),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        componentFile("src/components/auth/settings/shared/types.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "change-password",
      type: "registry:component",
      title: "Solid Change Password",
      description: "Solid change-password settings card.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        "@zaidan/tooltip"
      ],
      files: [
        componentFile(
          "src/components/auth/settings/security/change-password.tsx"
        ),
        ...passwordStrengthFiles,
        componentFile("src/components/auth/open-email-button.tsx"),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        componentFile("src/components/auth/settings/shared/types.ts"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "change-email",
      type: "registry:component",
      title: "Solid Change Email",
      description: "Solid change-email settings card.",
      files: [
        componentFile("src/components/auth/settings/account/change-email.tsx"),
        ...zaidanFormSupportFiles
      ]
    }),
    item({
      name: "email-verification-email",
      type: "registry:component",
      title: "Solid Email Verification Email",
      description:
        "Solid email template component that sends email verification links to users.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/email-verification.tsx")
    }),
    item({
      name: "magic-link-email",
      type: "registry:component",
      title: "Solid Magic Link Email",
      description:
        "Solid email template component that sends magic link authentication emails for passwordless sign-in.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/magic-link.tsx")
    }),
    item({
      name: "reset-password-email",
      type: "registry:component",
      title: "Solid Reset Password Email",
      description:
        "Solid email template component that sends password reset links to users.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/reset-password.tsx")
    }),
    item({
      name: "change-email-confirmation-email",
      type: "registry:component",
      title: "Solid Change Email Confirmation Email",
      description:
        "Solid email template component for approving an email address change from the current address.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles(
        "src/components/auth/email/change-email-confirmation.tsx"
      )
    }),
    item({
      name: "delete-account-verification-email",
      type: "registry:component",
      title: "Solid Delete Account Verification Email",
      description:
        "Solid email template component for verifying a permanent account deletion request.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles(
        "src/components/auth/email/delete-account-verification.tsx"
      )
    }),
    item({
      name: "password-changed-email",
      type: "registry:component",
      title: "Solid Password Changed Email",
      description:
        "Solid email template component that notifies users when their password has been changed.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/password-changed.tsx")
    }),
    item({
      name: "email-changed-email",
      type: "registry:component",
      title: "Solid Email Changed Email",
      description:
        "Solid email template component that notifies users when their email address has been changed.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/email-changed.tsx")
    }),
    item({
      name: "otp-email",
      type: "registry:component",
      title: "Solid OTP Email",
      description:
        "Solid email template component that sends one-time password (OTP) verification codes to users.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/otp-email.tsx")
    }),
    item({
      name: "new-device-email",
      type: "registry:component",
      title: "Solid New Device Email",
      description:
        "Solid email template component that notifies users when a new device signs in to their account.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/new-device.tsx")
    }),
    item({
      name: "organization-invitation-email",
      type: "registry:component",
      title: "Solid Organization Invitation Email",
      description:
        "Solid email template component that invites a user to join an organization.",
      dependencies: solidEmailDependencies,
      registryDependencies: [],
      files: emailFiles("src/components/auth/email/organization-invitation.tsx")
    }),
    item({
      name: "delete-user",
      type: "registry:component",
      title: "Solid Delete User",
      description:
        "Solid delete-user danger-zone card and confirmation dialog.",
      files: [
        ...reauthenticationFiles,
        componentFile("src/components/auth/delete-user/danger-zone.tsx"),
        componentFile("src/components/auth/delete-user/delete-account.tsx"),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        componentFile("src/components/auth/settings/shared/types.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "admin",
      type: "registry:component",
      title: "Solid Admin",
      description:
        "Static administration shell with user management, a user inspector, session details, and the stop-impersonating action.",
      dependencies: [
        ...solidAuthDependencies,
        "@tanstack/solid-pacer",
        "@tanstack/solid-store",
        "@tanstack/solid-table"
      ],
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("user-button"),
        "@zaidan/badge",
        "@zaidan/button",
        "@zaidan/dialog",
        "@zaidan/dropdown-menu",
        "@zaidan/input-group",
        "@zaidan/skeleton",
        "@zaidan/spinner",
        "@zaidan/table",
        "@zaidan/tabs"
      ],
      files: [
        libFile("src/lib/auth/admin-plugin.ts"),
        componentFile("src/components/auth/server-table-state.ts"),
        componentFile("src/components/auth/admin/admin.tsx"),
        componentFile("src/components/auth/admin/admin-table.ts"),
        componentFile("src/components/auth/admin/admin-users.tsx"),
        componentFile("src/components/auth/admin/stop-impersonating.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "multi-session",
      type: "registry:component",
      title: "Solid Multi Session",
      description: "Solid multi-session account switcher components.",
      registryDependencies: [
        betterAuthSolidRegistryDependency("auth-provider"),
        betterAuthSolidRegistryDependency("user-view")
      ],
      files: [
        libFile("src/lib/auth/multi-session-plugin.ts"),
        componentFile("src/components/auth/multi-session/manage-account.tsx"),
        componentFile("src/components/auth/multi-session/manage-accounts.tsx"),
        componentFile(
          "src/components/auth/multi-session/switch-account-submenu.tsx"
        ),
        componentFile(
          "src/components/auth/multi-session/switch-account-submenu-content.tsx"
        ),
        componentFile(
          "src/components/auth/multi-session/switch-account-submenu-item.tsx"
        ),
        componentFile("src/components/auth/settings/shared/helpers.ts"),
        componentFile("src/components/auth/settings/shared/types.ts"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "organization",
      type: "registry:component",
      title: "Solid Organization",
      description:
        "Solid organization setup with direct invitation acceptance, settings tab, organization switcher, and slug route shell.",
      dependencies: [
        ...solidAuthDependencies,
        "@solid-primitives/debounce",
        "@tanstack/solid-start",
        "@tanstack/solid-store",
        "@tanstack/solid-table"
      ],
      registryDependencies: [
        betterAuthSolidRegistryDependency("user-view"),
        betterAuthSolidRegistryDependency("additional-field")
      ],
      files: [
        libFile("src/lib/auth/organization-plugin.tsx"),
        componentFile("src/components/auth/organization/accept-invitation.tsx"),
        componentFile(
          "src/components/auth/organization/organizations-settings.tsx"
        ),
        componentFile("src/components/auth/organization/organizations.tsx"),
        componentFile("src/components/auth/organization/user-invitations.tsx"),
        componentFile(
          "src/components/auth/organization/user-invitation-row.tsx"
        ),
        componentFile(
          "src/components/auth/organization/user-invitation-row-skeleton.tsx"
        ),
        componentFile(
          "src/components/auth/organization/user-invitations-empty.tsx"
        ),
        componentFile(
          "src/components/auth/organization/create-organization-dialog.tsx"
        ),
        componentFile("src/components/auth/organization/slug-field.tsx"),
        componentFile(
          "src/components/auth/organization/organization-settings.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-teams.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-roles.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-profile.tsx"
        ),
        componentFile("src/components/auth/organization/organization-logo.tsx"),
        componentFile(
          "src/components/auth/organization/change-organization-logo.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-danger-zone.tsx"
        ),
        componentFile(
          "src/components/auth/organization/delete-organization.tsx"
        ),
        componentFile(
          "src/components/auth/organization/delete-organization-dialog.tsx"
        ),
        componentFile(
          "src/components/auth/organization/leave-organization.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-people.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-members.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-member-row.tsx"
        ),
        componentFile(
          "src/components/auth/organization/edit-member-roles-dialog.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-row-skeleton.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-invitations.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-invitation-row.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-invitations-empty.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-sortable-table-head.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-pagination.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-bulk-action.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-selection.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-state.ts"
        ),
        componentFile(
          "src/components/auth/organization/organization-table-view-options.tsx"
        ),
        componentFile("src/components/auth/organization/organization-table.ts"),
        componentFile(
          "src/components/auth/organization/invite-member-dialog.tsx"
        ),
        componentFile("src/components/auth/organization/organization-row.tsx"),
        componentFile(
          "src/components/auth/organization/organization-switcher.tsx"
        ),
        componentFile("src/components/auth/organization/team-switcher.tsx"),
        componentFile("src/components/auth/organization/organization-path.ts"),
        componentFile("src/components/auth/organization/organization-view.tsx"),
        componentFile(
          "src/components/auth/organization/organization-view-skeleton.tsx"
        ),
        componentFile(
          "src/components/auth/organization/organizations-empty.tsx"
        ),
        componentFile("src/components/auth/organization/organization.tsx"),
        componentFile("src/routes/organization/@{$slug}/$path.tsx"),
        ...zaidanInteractiveSupportFiles
      ]
    }),
    item({
      name: "theme",
      type: "registry:component",
      title: "Solid Theme",
      description:
        "Solid theme preference utilities and controls for auth surfaces.",
      registryDependencies: zaidanThemeUiRegistryDependencies,
      files: [
        libFile("src/lib/auth/theme-plugin.ts"),
        componentFile("src/components/auth/theme/appearance.tsx"),
        componentFile("src/components/auth/theme/theme-toggle-item.tsx"),
        componentFile("src/components/auth/theme/theme-plugin-state.ts"),
        libFile("src/lib/theme.ts")
      ]
    })
  ]
} satisfies SolidRegistryManifest

export const solidRegistryManifest = {
  ...solidRegistryBaseManifest,
  items: [
    ...solidRegistryBaseManifest.items,
    item({
      name: "all",
      type: "registry:item",
      title: "All",
      description:
        "Installs every Better Auth UI Solid component, plugin, and email template in one command.",
      dependencies: [],
      registryDependencies: solidRegistryBaseManifest.items.map(({ name }) =>
        betterAuthSolidRegistryDependency(name)
      ),
      files: []
    })
  ]
} satisfies SolidRegistryManifest
