import type { ExampleAuthRoot } from "./two-factor-root"
import {
  AuthSettings,
  readUsernameOptions,
  accountSettingsLayer
} from "@better-auth-ui/effect-ui"
import { Component } from "effect/ui"
import {
  changeEmailOtpFromSettings,
  changeEmailOtpAccountLayer
} from "./components/auth/email-otp/change-email-otp"
import type { AccountPluginCards } from "./components/auth/settings/view"
import { accountEmailOtpProviderLayer } from "./account-email-otp-adapter"
import { BrowserHost } from "effect/ui/html"
import { Effect, Layer, Option } from "effect"
import {
  AccountSettings,
  AccountSettingsEvent,
  makeAccountSettings
} from "./components/auth/settings/account-settings"
import type { ExampleThemes } from "./example-user-menu"

import { changePhoneNumberFromSettings } from "./components/auth/phone-number/change-phone-number"

function refreshAccount() {
  window.location.reload()
}

export function accountEmailSettingsFromSettings<R = never>(
  cards?: AccountPluginCards<R>
) {
  return Effect.map(
    changeEmailOtpFromSettings,
    Option.match({
      onNone: () => (cards ? makeAccountSettings(cards) : AccountSettings),
      onSome: (component) => {
        const ChangeEmailOtp = component.pipe(
          Component.provide(
            Layer.merge(
              changeEmailOtpAccountLayer,
              accountEmailOtpProviderLayer()
            )
          )
        )
        return makeAccountSettings(cards, (h, { className }) =>
          ChangeEmailOtp(h, {
            key: "email-otp",
            props: className === undefined ? {} : { className },
            onEmit: {
              AccountChanged: () => {
                refreshAccount()
                return undefined
              }
            }
          })
        )
      }
    })
  )
}

export const accountSettingsFromSettings = Effect.flatMap(
  changePhoneNumberFromSettings,
  Option.match({
    onNone: () => accountEmailSettingsFromSettings(),
    onSome: (ChangePhoneNumber) =>
      accountEmailSettingsFromSettings((h) =>
        ChangePhoneNumber(h, { key: "phone-number", props: {} })
      )
  })
)

export function mountAccountSettings({
  root,
  authRoot,
  themes,
  organizationsHref
}: {
  readonly root: HTMLElement
  readonly authRoot: ExampleAuthRoot
  readonly themes: ExampleThemes
  readonly organizationsHref?: string
}) {
  const username = AuthSettings.pipe(
    Effect.map(readUsernameOptions),
    Effect.provide(authRoot.settings),
    Effect.runSync,
    Option.getOrUndefined
  )
  const controller = authRoot.themeBinding ?? themes
  const accountProps = () => ({
    profile: username ? { usernameOptions: username } : { username: false },
    ...(authRoot.themeBinding?.props() ?? { theme: themes.getTheme() }),
    showManageAccounts: !!authRoot.multiSession,
    ...(authRoot.multiSession && {
      multiSession: authRoot.multiSession.localization
    }),
    accountHref: "/settings/account",
    securityHref: "/settings/security",
    ...(organizationsHref === undefined ? {} : { organizationsHref })
  })
  const app = Effect.gen(function* () {
    const options = {
      onEmit: AccountSettingsEvent.match({
        ThemeChanged: ({ theme }) => {
          controller.setTheme(theme)
        },
        AccountChanged: refreshAccount,
        SignedOut: () => {
          window.location.replace("/auth/sign-in")
        }
      })
    }
    const layer = authRoot.phoneNumber?.accountLayer
    const page = layer
      ? yield* BrowserHost.mountEffect(
          yield* accountSettingsFromSettings,
          accountProps(),
          root,
          options
        ).pipe(Effect.provide(layer))
      : yield* BrowserHost.mountEffect(
          yield* accountEmailSettingsFromSettings(),
          accountProps(),
          root,
          options
        )
    const unsubscribe = themes.subscribe(() => {
      page.setProps(accountProps())
    })
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    yield* Effect.never
  })

  Effect.runFork(
    app.pipe(
      Effect.provide(
        Layer.merge(
          authRoot.settings,
          accountSettingsLayer(undefined, {
            displayUsername:
              username !== undefined &&
              (username.displayUsername || !!authRoot.multiSession)
          })
        )
      ),
      Effect.scoped
    )
  )
}
