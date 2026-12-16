import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "siwe",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "lib/wallet-manager.ts",
    "lib/verify-wallet-message.ts"
  ],
  diagnosticFiles: ["app-layers", "install-smoke"],
  smoke: `import { authClient } from "./lib/auth-client"
import { walletManager } from "./lib/wallet-manager"
import { ethereumFromSettings } from "@/components/auth/sign-in-ethereum"
import { siwePlugin } from "@/components/auth/siwe-plugin"
import { createEip1193WalletConnector } from "@better-auth-ui/core/plugins/siwe"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect } from "effect"
import { verifyMessage } from "viem"
import { generateSiweNonce } from "viem/siwe"
if (typeof verifyMessage !== "function" || !generateSiweNonce()) throw new Error("Server SIWE prerequisites are unavailable")
const connector = createEip1193WalletConnector()
for (const mode of ["absent", "sign-in", "wallets"]) {
  const plugins = mode === "absent" ? [] : [siwePlugin({ connector, domain: "app.example.com", uri: "https://app.example.com", ...(mode === "wallets" && {walletManager}) })]
  await Effect.runPromise(Effect.gen(function* () {
    const action = ethereumFromSettings(yield* AuthSettings)
    if (Boolean(action?.Button) !== (mode !== "absent")) throw new Error("Incorrect SIWE registration")
    if (Boolean(action?.WalletAccounts) !== (mode === "wallets")) throw new Error("Incorrect wallet management registration")
  }).pipe(Effect.provide(AuthSettings.layer({authClient, plugins}))))
}
`
})
