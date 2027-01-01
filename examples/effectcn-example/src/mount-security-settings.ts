import { AuthSettings, readPasskeyOptions } from "@better-auth-ui/effect-ui"
import {
  ethereumFromSettings,
  type EthereumAction
} from "./components/auth/sign-in-ethereum"
import type { ExampleAuthRoot } from "./two-factor-root"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Match, Option } from "effect"
import { Component } from "effect/ui"
import {
  ChangePassword,
  makeChangePassword
} from "./components/auth/settings/security/change-password"
import { setPasswordOtpFromSettings } from "./components/auth/email-otp/set-password-otp"
import { setPasswordOtpLayer } from "./components/auth/email-otp/set-password-otp-commands"
import { BrowserHost } from "effect/ui/html"
import { Passkeys } from "./components/auth/security-passkeys/passkeys"
import {
  registeredApiKeys,
  fixturePersonalApiKeys
} from "./organization-api-key-host"
import { fixtureDeleteLayer } from "./fixture-delete-account"
import { DangerZone } from "./components/auth/security-delete-account/danger-zone"
import { TwoFactorSettings } from "./components/auth/security-two-factor/two-factor-settings"
import { makeSecuritySettings } from "./components/auth/settings/security/security-settings"
import { securityViewLayer } from "./components/auth/settings/security-live-layer"
import { LinkSecurityAccount } from "./components/auth/settings/security/commands"
import { emailRecoveryContinuation } from "./components/auth/email-otp/email-recovery-continuation"
import { resetOtpHref } from "./email-otp-flow-layers"

async function reauthenticate() {
  try {
    const result = await createAuthClient().signOut({
      fetchOptions: { redirect: "error" }
    })
    if (!result.error && result.data.success) {
      window.location.replace("/auth/sign-in")
      return
    }
  } catch {
    // Leave sign-out to the regular flow if the private session could not be ended.
  }
  window.location.assign("/auth/sign-out")
}

type TwoFactorOptions = ExampleAuthRoot["plugin"]

export const securityPasswordFromSettings = Effect.map(
  setPasswordOtpFromSettings,
  Option.match({
    onNone: () => ChangePassword,
    onSome: (component) => {
      const SetPasswordOtp = Component.provide(component, setPasswordOtpLayer())
      return makeChangePassword((h, props, established) =>
        SetPasswordOtp(h, {
          key: "set-password-otp",
          props,
          onEmit: { PasswordEstablished: () => established() }
        })
      )
    }
  })
)

const configuredSecurity = (
  twoFactor: TwoFactorOptions,
  Password: typeof ChangePassword,
  RegisteredPasskeys?: typeof Passkeys,
  WalletAccounts?: NonNullable<EthereumAction>["WalletAccounts"],
  PersonalApiKeys?: ReturnType<typeof fixturePersonalApiKeys>,
  RegisteredDangerZone?: typeof DangerZone
) =>
  makeSecuritySettings(
    (h) =>
      h.div.class("flex flex-col gap-4 md:gap-6").children(
        Option.isSome(twoFactor) &&
          TwoFactorSettings(h, {
            props: {
              enrollmentMethods: twoFactor.value.enrollmentMethods,
              allowPasswordless: twoFactor.value.allowPasswordless,
              backupCodes: twoFactor.value.backupCodes,
              localization: twoFactor.value.localization
            }
          }),
        (window.location.hostname === "localhost" ||
          (window.location.protocol === "https:" && window.isSecureContext)) &&
          RegisteredPasskeys?.(h, { props: {} }),
        WalletAccounts?.(h, { key: "wallet-accounts", props: {} }),
        PersonalApiKeys?.(h, { props: {} }),
        RegisteredDangerZone?.(h, {
          props: {},
          onEmit: {
            AccountDeleted: () => ({ _tag: "SignedOut" }),
            ReauthenticationRequested: () => {
              void reauthenticate()
              return undefined
            }
          }
        })
      ),
    Password
  )

export const securityFromSettings = (twoFactor: TwoFactorOptions) =>
  Effect.gen(function* () {
    const auth = yield* AuthSettings
    const Password = yield* securityPasswordFromSettings
    const keys = registeredApiKeys(auth)
    return configuredSecurity(
      twoFactor,
      Password,
      Option.isSome(readPasskeyOptions(auth))
        ? Component.provide(Passkeys, Layer.succeed(AuthSettings, auth))
        : undefined,
      ethereumFromSettings(auth)?.WalletAccounts,
      keys ? fixturePersonalApiKeys(keys) : undefined,
      Component.provide(
        DangerZone,
        Layer.merge(Layer.succeed(AuthSettings, auth), fixtureDeleteLayer)
      )
    )
  })

const githubLink = LinkSecurityAccount.toLayer(({ providerId }) =>
  Effect.promise(async () => {
    if (providerId !== "github") {
      return "unavailable" as const
    }
    try {
      const { data, error } = await createAuthClient().linkSocial({
        provider: "github",
        callbackURL: "/settings/security",
        disableRedirect: true
      })
      if (error) {
        return error.status === 401
          ? ("reauthentication-required" as const)
          : ("unavailable" as const)
      }
      const target = data.url && URL.parse(data.url)
      if (
        !target ||
        target.origin !== "https://github.com" ||
        target.pathname !== "/login/oauth/authorize"
      ) {
        return "unconfirmed" as const
      }
      window.location.assign(target.href)
      return "redirecting" as const
    } catch {
      return "unconfirmed" as const
    }
  })
)

export function mountSecuritySettings(
  root: HTMLElement,
  twoFactor: TwoFactorOptions,
  organizationsHref?: string,
  settings?: ExampleAuthRoot["settings"]
) {
  const launcher = root.dataset["exampleLauncher"] === "true"
  const github = launcher && root.dataset["github"] === "true"
  const commands = github
    ? Layer.merge(securityViewLayer(), githubLink)
    : securityViewLayer()
  const enrollment: TwoFactorOptions = launcher
    ? Option.map(twoFactor, (plugin) => ({
        ...plugin,
        enrollmentMethods: ["totp", "otp"] as const
      }))
    : twoFactor
  const Security = settings
    ? Effect.runSync(
        securityFromSettings(enrollment).pipe(Effect.provide(settings))
      )
    : configuredSecurity(enrollment, ChangePassword)
  return BrowserHost.mount(
    Security,
    {
      emailAndPassword: { enabled: true, passwordReset: "otp" },
      socialProviders:
        !launcher || github ? [{ id: "github", name: "GitHub" }] : [],
      accountHref: "/settings/account",
      securityHref: "/settings/security",
      ...(organizationsHref === undefined ? {} : { organizationsHref }),
      signOutHref: "/auth/sign-out"
    },
    root,
    {
      head: false,
      onEmit: Match.valueTags({
        SignedOut: () => {
          window.location.replace("/auth/sign-in")
        },
        PasswordResetCodeSent: ({ email }) => {
          if (launcher) {
            emailRecoveryContinuation(resetOtpHref).remember(email)
            window.location.assign(resetOtpHref)
          }
        }
      })
    }
  ).pipe(Layer.provide(commands), Layer.launch, Effect.runFork)
}
