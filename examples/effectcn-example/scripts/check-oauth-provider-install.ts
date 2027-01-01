import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "oauth-provider",
  guideFiles: [
    "personal-clients.ts",
    "organization-clients.ts",
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "routes/oauth-routes.ts",
    "scope-map.ts",
    "scope-list.ts",
    "scope-resolver.ts",
    "signup-continuation.ts",
    "routes/select-workspace.ts",
    "connected-applications.ts",
    "oauth-components.ts"
  ],
  diagnosticFiles: ["app-layers"],
  smoke: `import { oauthProviderPlugin, bindOAuthProvider, createOAuthProviderUiClient } from "@/components/auth/oauth-provider-plugin"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect } from "effect"
const client = createOAuthProviderUiClient()
const host = { client, session: null, origin: "http://localhost", allowedRedirectOrigins: [], navigate: () => {}, copy: async () => {} }
for (const enabled of [false, true]) {
 await Effect.runPromise(Effect.gen(function*() {
  const ui = bindOAuthProvider(yield* AuthSettings,host)
  if (!!ui !== enabled) throw new Error("Unexpected registration")
  if (ui && (ui.settingsTabs.length || ui.organizationTabs.length || ui.securityCards.length)) throw new Error("Management contributed for guest")
 }).pipe(Effect.provide(AuthSettings.layer({authClient: client, plugins: enabled ? [oauthProviderPlugin()] : []}))))
}`
})
