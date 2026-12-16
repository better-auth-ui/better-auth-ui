import { AuthSettings, requestMagicLinkLayer } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { magicLinkClient } from "better-auth/client/plugins"
import { Effect, Layer, Option, Redacted } from "effect"
import { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import { launcherLink } from "./launcher-auth"
import {
  magicLinkFromSettings,
  readEmailCodeEntry
} from "./components/auth/magic-link/magic-link"
import { mountMagicLinkForm } from "./components/auth/magic-link-plugin"
import {
  MAGIC_LINK_SENT_STORAGE_KEY,
  magicLinkSentFromSettings
} from "./components/auth/magic-link/magic-link-sent"
import { isCleanPage } from "./password-recovery-otp-route"
import { publicSignInPath, publicSignUpPath } from "./public-navigation-meta"
import type { ExampleAuthRoot } from "./two-factor-root"

export { openMagicLinkSent } from "./components/auth/magic-link-plugin"

export function emailCodeEntryFor(
  settings: AuthSettings["Service"],
  launcherUrl?: URL
) {
  const entry = readEmailCodeEntry(settings)
  return entry && launcherUrl
    ? { ...entry, href: launcherLink(launcherUrl, entry.href) }
    : entry
}

export function magicLinkForRoot(root: ExampleAuthRoot) {
  const client = createAuthClient({ plugins: [magicLinkClient()] })
  return magicLinkFromSettings.pipe(
    Effect.provide(root.settings),
    Effect.map(
      Option.map((component) =>
        Component.provide(
          component,
          requestMagicLinkLayer(client, window.location.origin)
        )
      )
    )
  )
}

function readSubmittedEmail() {
  try {
    const value = sessionStorage.getItem(MAGIC_LINK_SENT_STORAGE_KEY)
    return value ? Redacted.make(value) : undefined
  } catch {
    return undefined
  }
}

export function mountMagicLink(
  container: HTMLElement,
  root: ExampleAuthRoot,
  url: URL,
  launcherUrl?: URL
) {
  const entry = root.magicLink
  if (!entry) return false
  if (isCleanPage(url, entry.sentHref)) {
    document.title = "Check your email · EffectCN Example"
    magicLinkSentFromSettings.pipe(
      Effect.provide(root.settings),
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (component) =>
            BrowserHost.mount(
              component,
              { email: readSubmittedEmail() },
              container
            )
        })
      ),
      Layer.unwrap,
      Layer.launch,
      Effect.runFork
    )
    return true
  }
  const fallback =
    url.pathname === publicSignInPath &&
    entry.fallback &&
    !root.phoneNumber?.fallback &&
    !root.emailOtp?.fallback
  if (!isCleanPage(url, entry.href) && !fallback) return false
  document.title = "Sign In · EffectCN Example"
  const link = (href: string) =>
    launcherUrl ? launcherLink(launcherUrl, href) : href
  Effect.flatMap(AuthSettings, (settings) =>
    mountMagicLinkForm(container, {
      authSettings: root.settings,
      authClient: createAuthClient({ plugins: [magicLinkClient()] }),
      onSignedIn: () => {
        window.location.assign(Redacted.value(entry.props.callbackURL))
      },
      props: {
        ...entry.props,
        signInHref: link(publicSignInPath),
        signUpHref: link(publicSignUpPath),
        emailCodeEntry: emailCodeEntryFor(settings, launcherUrl)
      }
    })
  ).pipe(
    Effect.provide(root.settings),
    Layer.effectDiscard,
    Layer.launch,
    Effect.runFork
  )
  return true
}
