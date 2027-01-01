import { createAuthPlugin } from "@better-auth-ui/core"
import {
  adminPlugin as coreAdminPlugin,
  type AdminPluginOptions,
  isImpersonatingSession
} from "@better-auth-ui/core/plugins/admin"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option } from "effect"
import { Component } from "effect/ui"
import { StopImpersonating, stopImpersonatingLayer } from "./stop-impersonating"

export const adminPlugin = createAuthPlugin(
  coreAdminPlugin.id,
  (options: AdminPluginOptions = {}) => ({
    ...coreAdminPlugin(options),
    userMenuItems: [StopImpersonating] as const
  })
)

export function readAdminMenuItem(
  settings: Pick<AuthSettings["Service"], "plugins">,
  session: unknown
) {
  if (!isImpersonatingSession(session)) return Option.none()

  return Array.findFirst(
    settings.plugins,
    (plugin) => plugin.id === adminPlugin.id
  ).pipe(
    Option.flatMap((plugin) => {
      const label = plugin.localization?.["stopImpersonating"]
      if (
        !("userMenuItems" in plugin) ||
        !globalThis.Array.isArray(plugin.userMenuItems) ||
        !plugin.userMenuItems.includes(StopImpersonating) ||
        typeof label !== "string"
      )
        return Option.none()

      return Option.some({ component: StopImpersonating, props: { label } })
    })
  )
}

export function adminUserMenu(
  settings: Pick<AuthSettings["Service"], "plugins">,
  options: {
    readonly session: unknown
    readonly client: Parameters<typeof stopImpersonatingLayer>[0]
    readonly onRestored: () => void
  }
) {
  const item = readAdminMenuItem(settings, options.session)
  if (Option.isNone(item)) return undefined

  return {
    component: Component.provide(
      item.value.component,
      stopImpersonatingLayer(options.client)
    ),
    label: item.value.props.label,
    onRestored: options.onRestored
  }
}
