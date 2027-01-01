import type { MultiSessionBinding } from "./components/auth/multi-session-plugin"
import { AccountSettingsEvent } from "./components/auth/settings/definition"
import { accountSettingsLayer } from "@better-auth-ui/effect-ui"
import type { adminUserMenu } from "./components/auth/admin-plugin"
import type { ThemeBinding } from "./components/auth/theme-plugin"
import { BrowserHost } from "effect/ui/html"
import { Effect, Predicate } from "effect"
import {
  UserButton,
  type UserButtonProps,
  type UserTheme
} from "./components/user/user-button"

import { launcherLink } from "./launcher-auth"
import { publicSignInPath, publicSignUpPath } from "./public-navigation-meta"
import type { UserIdentity } from "./components/user/user-avatar"

function savedTheme(themeKey: string | undefined): UserTheme {
  if (!themeKey) {
    return "system"
  }

  try {
    const value = window.localStorage.getItem(themeKey)
    if (value === "light" || value === "dark") {
      return value
    }
  } catch {
    // Theme selection still works for this page when storage is unavailable.
  }

  return "system"
}

export type ExampleThemes = {
  getTheme: () => UserTheme
  setTheme: (theme: UserTheme) => void
  subscribe: (listener: (theme: UserTheme) => void) => () => void
}

export function createExampleThemes(): ExampleThemes {
  const root = document.documentElement
  const themeKey = root.dataset["themeStorageKey"]
  let theme = savedTheme(themeKey)
  const dark = window.matchMedia("(prefers-color-scheme: dark)")
  const applyTheme = () => {
    if (theme === "system") {
      root.dataset["mode"] = dark.matches ? "dark" : "light"
    } else {
      root.dataset["mode"] = theme
    }
  }

  applyTheme()

  const listeners = new Set<(theme: UserTheme) => void>()
  const setTheme = (next: UserTheme) => {
    theme = next
    try {
      if (themeKey) {
        window.localStorage.setItem(themeKey, theme)
      }
    } catch {
      // Persistence is best-effort; the current page still updates.
    }

    applyTheme()
    for (const listener of listeners) listener(theme)
  }

  return {
    getTheme: () => theme,
    setTheme,
    subscribe(listener: (theme: UserTheme) => void) {
      if (listeners.size === 0) {
        applyTheme()
        dark.addEventListener("change", applyTheme)
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) dark.removeEventListener("change", applyTheme)
      }
    }
  }
}

export function mountUserMenus({
  user,
  themes,
  binding,
  adminMenu,
  multiSession,
  header,
  center,
  fixtureEnabled
}: {
  readonly themes: ExampleThemes
  readonly binding?: ThemeBinding | undefined
  readonly multiSession?: MultiSessionBinding | undefined
  readonly adminMenu?: ReturnType<typeof adminUserMenu>
  readonly user: typeof UserIdentity.Type | undefined
  readonly header: HTMLElement | null
  readonly center: HTMLElement | null
  readonly fixtureEnabled: boolean
}) {
  const controller = binding ?? themes
  const launcher = document.querySelector('#app[data-example-launcher="true"]')
  const guestLink = (path: string) =>
    launcher ? launcherLink(new URL(window.location.href), path) : path
  const userActions: UserButtonProps = user
    ? { user, settingsHref: "/settings/account", signOutHref: "/auth/sign-out" }
    : {
        signInHref: guestLink(publicSignInPath),
        ...((fixtureEnabled || launcher) && {
          signUpHref: guestLink(publicSignUpPath)
        })
      }

  const mount = (
    element: HTMLElement | null,
    { key, size }: { readonly key: string; readonly size: "icon" | "default" }
  ) =>
    Effect.gen(function* () {
      if (!element) {
        return
      }

      const props = (): UserButtonProps => ({
        ...userActions,
        size,
        ...(binding?.props() ?? { theme: themes.getTheme() })
      })
      const refresh = yield* Effect.gen(function* () {
        if (adminMenu && user) {
          const menuProps = () => ({
            label: adminMenu.label,
            userButton: props()
          })
          const menu = yield* BrowserHost.mountEffect(
            adminMenu.component,
            menuProps(),
            element,
            {
              key,
              head: false,
              onEmit: (event) => {
                if (Predicate.isTagged(event, "StoppedImpersonating")) {
                  adminMenu.onRestored()
                } else if ("theme" in event) {
                  controller.setTheme(event.theme)
                }
              }
            }
          )
          return () => {
            menu.setProps(menuProps())
          }
        }

        if (multiSession && user) {
          const menu = yield* BrowserHost.mountEffect(
            multiSession.UserButton,
            props(),
            element,
            {
              key,
              head: false,
              onEmit: AccountSettingsEvent.match({
                AccountChanged: () => {
                  window.location.reload()
                },
                SignedOut: () => {
                  window.location.replace("/auth/sign-in")
                },
                ThemeChanged: ({ theme }) => {
                  controller.setTheme(theme)
                }
              })
            }
          ).pipe(Effect.provide(accountSettingsLayer()))
          return () => {
            menu.setProps(props())
          }
        }

        const menu = yield* BrowserHost.mountEffect(
          UserButton,
          props(),
          element,
          {
            key,
            head: false,
            onEmit: ({ theme }) => {
              controller.setTheme(theme)
            }
          }
        )
        return () => {
          menu.setProps(props())
        }
      })
      const unsubscribe = themes.subscribe(refresh)
      yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    })

  Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        yield* mount(header, { key: "header-account", size: "icon" })
        yield* mount(center, { key: "home-account", size: "default" })
        yield* Effect.never
      })
    )
  )
}
