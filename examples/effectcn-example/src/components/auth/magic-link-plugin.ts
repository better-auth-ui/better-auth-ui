import {
  magicLinkPlugin as createMagicLinkPlugin,
  type MagicLinkPluginOptions
} from "@better-auth-ui/core/plugins/magic-link"

import {
  AuthSettings,
  readMagicLinkOptions,
  requestMagicLinkLayer
} from "@better-auth-ui/effect-ui"
import { Effect, type Layer, Option, Redacted } from "effect"
import type { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import {
  MagicLinkEvent,
  magicLinkFromSettings,
  type makeMagicLink
} from "./magic-link/magic-link"
import { MAGIC_LINK_SENT_STORAGE_KEY } from "./magic-link/magic-link-sent"

export { readMagicLinkOptions }
export type { MagicLinkPluginOptions }

export const magicLinkPlugin = Object.assign(
  (options: MagicLinkPluginOptions = {}) => createMagicLinkPlugin(options),
  { id: createMagicLinkPlugin.id }
)

export function openMagicLinkSent(sentHref: string, email: Redacted.Redacted) {
  try {
    sessionStorage.setItem(MAGIC_LINK_SENT_STORAGE_KEY, Redacted.value(email))
  } catch {
    /* The generic acknowledgement also works without storage. */
  }
  window.location.assign(sentHref)
}

export function mountMagicLinkForm(
  host: HTMLElement,
  {
    authSettings,
    authClient,
    onSignedIn,
    props = {}
  }: {
    readonly authSettings: Layer.Layer<AuthSettings>
    readonly authClient: Parameters<typeof requestMagicLinkLayer>[0]
    readonly onSignedIn?: () => void
    readonly props?: Component.Props<ReturnType<typeof makeMagicLink>>
  }
) {
  return Effect.gen(function* () {
    const settings = yield* AuthSettings
    const maybeOptions = readMagicLinkOptions(settings)
    if (Option.isNone(maybeOptions)) return
    const maybeForm = yield* magicLinkFromSettings
    if (Option.isNone(maybeForm)) return
    const sentHref = `/auth/${maybeOptions.value.viewPaths.auth.magicLinkSent}`
    yield* BrowserHost.mountEffect(maybeForm.value, props, host, {
      onEmit: MagicLinkEvent.match({
        SignedIn: () => onSignedIn?.(),
        RequestAcknowledged: ({ email }) => {
          openMagicLinkSent(sentHref, email)
        }
      })
    }).pipe(
      Effect.provide(requestMagicLinkLayer(authClient, window.location.origin))
    )
  }).pipe(Effect.provide(authSettings))
}
