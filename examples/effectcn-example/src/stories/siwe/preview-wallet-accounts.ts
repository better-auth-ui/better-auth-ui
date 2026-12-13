import { defaultAuthLocale } from "@better-auth-ui/core"
import type {
  SiweWalletAccount,
  SiweWalletConnector,
  SiweWalletManager
} from "@better-auth-ui/core/plugins/siwe"
import { Array } from "effect"
import { siwePlugin } from "../../components/auth/siwe-plugin"
import { makeWalletAccounts } from "../../components/auth/siwe/wallet-accounts"

const connector: SiweWalletConnector = {
  id: "storybook-wallet",
  label: "Storybook wallet",
  connect: () =>
    Promise.resolve({
      address: "0x0000000000000000000000000000000000000002",
      chainId: 1
    }),
  signMessage: () => Promise.resolve("storybook-signature")
}

export function makePreviewWalletAccounts(walletDomain = "storybook.local") {
  const createdAt = new Date("2026-06-18T14:00:00Z")
  let wallets: SiweWalletAccount[] = [
    {
      address: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      id: "wallet_storybook",
      createdAt,
      chainId: 1,
      isPrimary: true
    }
  ]
  const selectPrimary = (id: string) => {
    wallets = Array.map(wallets, (wallet) => ({
      ...wallet,
      isPrimary: wallet.id === id
    }))
  }
  const manager: SiweWalletManager = {
    list: () => Promise.resolve(wallets),
    createLinkChallenge: () =>
      Promise.resolve({ message: "Storybook wallet linking challenge" }),
    link({ address, chainId }) {
      const id = `${chainId}:${address}`
      if (!wallets.some((wallet) => wallet.id === id))
        wallets = [
          ...wallets,
          {
            id,
            address,
            chainId,
            createdAt,
            isPrimary: Array.isReadonlyArrayEmpty(wallets)
          }
        ]
      return Promise.resolve()
    },
    unlink(id) {
      wallets = Array.filter(wallets, (wallet) => wallet.id !== id)
      if (
        Array.isReadonlyArrayNonEmpty(wallets) &&
        !wallets.some((wallet) => wallet.isPrimary)
      )
        selectPrimary(wallets[0].id)
      return Promise.resolve()
    },
    setPrimary(id) {
      selectPrimary(id)
      return Promise.resolve()
    }
  }
  const plugin = siwePlugin({
    connector,
    domain: walletDomain,
    uri: `https://${walletDomain}`,
    walletManager: manager
  })
  return makeWalletAccounts(plugin, defaultAuthLocale.localization, manager)
}
