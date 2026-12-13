import { createAuthPlugin } from "@better-auth-ui/core"
import {
  oauthProviderPlugin as corePlugin,
  type OAuthProviderPluginOptions
} from "@better-auth-ui/core/plugins/oauth-provider"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import {
  OAuthProviderSlots,
  type OAuthProviderHost
} from "./oauth-provider/host/slots"

import { isRedirectSafeClient } from "./oauth-provider/host/client"

export { createOAuthProviderUiClient } from "./oauth-provider/host/client"
export type { OAuthProviderHost } from "./oauth-provider/host/slots"

export const oauthProviderPlugin = createAuthPlugin(
  corePlugin.id,
  (options: OAuthProviderPluginOptions = {}) => {
    const core = corePlugin(options)
    return { ...core, oauthProviderSlots: new OAuthProviderSlots(core) }
  }
)

export function bindOAuthProvider(
  settings: AuthSettings["Service"],
  host: OAuthProviderHost
) {
  const plugin = settings.plugins.find((p) => p.id === oauthProviderPlugin.id)
  if (
    !plugin ||
    !("oauthProviderSlots" in plugin) ||
    !(plugin.oauthProviderSlots instanceof OAuthProviderSlots)
  ) {
    return undefined
  }
  if (
    settings.authClient !== host.client ||
    !isRedirectSafeClient(host.client)
  ) {
    throw new Error(
      "OAuth Provider requires the registered redirect-safe UI client"
    )
  }
  return plugin.oauthProviderSlots.bind(
    settings,
    host,
    plugin.localization ?? {}
  )
}
