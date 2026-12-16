import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "agent-auth",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "agent-approval-route.ts",
    "lib/passkey-approval.ts"
  ],
  diagnosticFiles: ["app-layers", "install-smoke"],
  smoke: `import { agentAuthPlugin } from "@/components/auth/agent-auth-plugin"
import { agentAuthAdapter } from "@/lib/auth-client"
const plugin = agentAuthPlugin({adapter: agentAuthAdapter, grants: false})
if (!plugin.views.auth.agentApproval || plugin.securityCards.length !== 0) throw new Error("Unexpected Agent Auth registration")
`
})
