import assert from "node:assert/strict"
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { API } from "tsrs/async"
import { collectProgramDiagnostics, formatDiagnostics } from "./typescript-api"

const root = resolve(import.meta.dirname, "../..")
const packages = [
  "core",
  "effect-ui",
  "react",
  "solid",
  "heroui",
  "react-native",
  "locales"
]
const fixtures = {
  effectUI: `
    import { AuthSettings, authLayer, type AuthLayerOptions } from '@better-auth-ui/effect-ui';
    declare const options: AuthLayerOptions;
    void AuthSettings; void authLayer(options);
  `,
  core: `
    import { resolveAuthConfig } from '@better-auth-ui/core';
    import { ensureSessionServer } from '@better-auth-ui/core/server';
    void resolveAuthConfig; void ensureSessionServer;
  `,
  builtin: `
    import '@better-auth-ui/core/plugins/organization';
    import type { SettingsView, AuthView } from '@better-auth-ui/core';
    const settings: SettingsView = 'organizations';
    const auth: AuthView = 'acceptInvitation';
  `,
  external: `
    import type { SettingsView } from '@better-auth-ui/core';
    import '@better-auth-ui/core/lib/view-paths';
    declare module '@better-auth-ui/core/lib/view-paths' {
      interface SettingsViewPaths { cart?: string }
    }
    const view: SettingsView = 'cart';
  `,
  isolation: `
    import type { SettingsView } from '@better-auth-ui/core';
    // @ts-expect-error Organization views require the plugin import.
    const view: SettingsView = 'organizations';
  `,
  react: `
    import { AuthProvider, useSession } from '@better-auth-ui/react';
    import { ResetPasswordEmail } from '@better-auth-ui/react/email';
    import { useOrganization } from '@better-auth-ui/react/plugins/organization';
    void AuthProvider; void useSession; void ResetPasswordEmail; void useOrganization;
  `,
  solid: `
    import { AuthProvider, useSession } from '@better-auth-ui/solid';
    import { ResetPasswordEmail } from '@better-auth-ui/solid/email';
    import { useOrganization } from '@better-auth-ui/solid/plugins/organization';
    void AuthProvider; void useSession; void ResetPasswordEmail; void useOrganization;
  `,
  heroui: `
    import { AuthProvider } from '@better-auth-ui/heroui';
    import { ResetPasswordEmail } from '@better-auth-ui/heroui/email';
    void AuthProvider; void ResetPasswordEmail;
  `,
  reactNative: `
    import { AuthProvider, createExpoRouterNavigation, createReactNavigationNavigation } from '@better-auth-ui/react-native';
    import { organizationPlugin, usernamePlugin } from '@better-auth-ui/react-native/plugins';
    void AuthProvider; void createExpoRouterNavigation; void createReactNavigationNavigation;
    void organizationPlugin; void usernamePlugin;
    import '@better-auth-ui/react-native/plugins/admin';
    import '@better-auth-ui/react-native/plugins/agent-auth';
    import '@better-auth-ui/react-native/plugins/anonymous';
    import '@better-auth-ui/react-native/plugins/api-key';
    import '@better-auth-ui/react-native/plugins/billing';
    import '@better-auth-ui/react-native/plugins/dash';
    import '@better-auth-ui/react-native/plugins/delete-user';
    import '@better-auth-ui/react-native/plugins/device-authorization';
    import '@better-auth-ui/react-native/plugins/email-otp';
    import '@better-auth-ui/react-native/plugins/last-login-method';
    import '@better-auth-ui/react-native/plugins/magic-link';
    import '@better-auth-ui/react-native/plugins/multi-session';
    import '@better-auth-ui/react-native/plugins/oauth-provider';
    import '@better-auth-ui/react-native/plugins/organization';
    import '@better-auth-ui/react-native/plugins/passkey';
    import '@better-auth-ui/react-native/plugins/phone-number';
    import '@better-auth-ui/react-native/plugins/siwe';
    import '@better-auth-ui/react-native/plugins/sso';
    import '@better-auth-ui/react-native/plugins/theme';
    import '@better-auth-ui/react-native/plugins/two-factor';
    import '@better-auth-ui/react-native/plugins/username';
    createReactNavigationNavigation({
      navigation: { navigate: () => {} },
      screens: { auth: { signIn: 'SignIn' } }
    });
  `,
  locales: `
    import { defineAuthLocale } from '@better-auth-ui/locales';
    import { deDE } from '@better-auth-ui/locales/de-DE';
    import { enUS } from '@better-auth-ui/locales/en-US';
    import { esES } from '@better-auth-ui/locales/es-ES';
    void defineAuthLocale; void deDE; void enUS; void esES;
  `
}
const modes = [
  ["node16", "node16", "node16"],
  ["nodenext", "nodenext", "nodenext"],
  ["bundler", "esnext", "bundler"]
] as const

const directory = await mkdtemp(resolve(tmpdir(), "auth-declaration-consumer-"))
const api = new API({ cwd: directory })
try {
  await mkdir(resolve(directory, "node_modules/@better-auth-ui"), {
    recursive: true
  })
  for (const name of packages) {
    await readFile(resolve(root, `packages/${name}/dist/index.d.ts`)).catch(
      () => assert.fail(`Build ${name} before checking consumers`)
    )
    await symlink(
      resolve(root, `packages/${name}`),
      resolve(directory, `node_modules/@better-auth-ui/${name}`),
      "dir"
    )
  }

  const cases: { name: string; mode: string; config: string }[] = []
  for (const [name, content] of Object.entries(fixtures)) {
    for (const [mode, module, moduleResolution] of modes) {
      const caseDirectory = resolve(directory, "cases", `${name}-${mode}`)
      await mkdir(caseDirectory, { recursive: true })
      await writeFile(resolve(caseDirectory, "case.mts"), content)
      const config = resolve(caseDirectory, "tsconfig.json")
      await writeFile(
        config,
        `${JSON.stringify(
          {
            compilerOptions: {
              module,
              moduleResolution,
              noEmit: true,
              strict: true,
              // Match typical consumers; explicit symbol and augmentation
              // assignments must still typecheck even when dependency checking
              // is skipped.
              skipLibCheck: true,
              types: [],
              target: "esnext",
              jsx: "react-jsx"
            },
            include: ["case.mts"]
          },
          null,
          2
        )}\n`
      )
      cases.push({ name, mode, config })
    }
  }

  const snapshot = await api.createSnapshot({
    openProjects: cases.map((entry) => entry.config)
  })
  try {
    for (const entry of cases) {
      const project = snapshot.getConfiguredProject(entry.config)
      assert.ok(project, `Cannot open ${entry.name} (${entry.mode})`)
      const diagnostics = await collectProgramDiagnostics(project.program)
      assert.equal(
        diagnostics.length,
        0,
        `${entry.name} (${entry.mode}):\n${await formatDiagnostics(diagnostics, directory)}`
      )
    }
  } finally {
    await snapshot.dispose()
  }

  console.log(
    `Declaration consumers passed: ${Object.keys(fixtures).length} fixtures across ${modes.length} resolution modes.`
  )
} finally {
  await api.close()
  await rm(directory, { recursive: true, force: true })
}
