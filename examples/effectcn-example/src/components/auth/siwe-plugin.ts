import { siwePlugin } from "@better-auth-ui/core/plugins/siwe"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option } from "effect"
import {
  makeEthereumButton,
  type SignWallet
} from "./siwe/sign-in-ethereum-button"
import { makeWalletAccounts } from "./siwe/wallet-accounts"

export { siwePlugin }

export function siweAction(
  settings: Pick<AuthSettings["Service"], "plugins" | "localization">,
  sign: SignWallet
) {
  const plugin = Option.getOrUndefined(
    Array.findFirst(
      settings.plugins,
      (entry): entry is ReturnType<typeof siwePlugin> =>
        entry.id === siwePlugin.id &&
        "connector" in entry &&
        "localization" in entry
    )
  )
  if (!plugin) return undefined
  return {
    Button: makeEthereumButton(plugin, settings.localization, sign),
    WalletAccounts: plugin.walletManager
      ? makeWalletAccounts(plugin, settings.localization, plugin.walletManager)
      : undefined
  }
}
