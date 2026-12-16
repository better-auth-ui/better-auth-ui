import type { Meta, StoryObj } from "@storybook/html-vite"
import { BrowserHost } from "effect/ui/html"
import { renderPreviewCanvas } from "./stories/security/preview-canvas"
import { makePreviewWalletAccounts } from "./stories/siwe/preview-wallet-accounts"
import "./styles.css"

type WalletArgs = { walletDomain?: string }

const meta = {
  id: "effect-ui-siwe",
  title: "Effect UI Kit/Plugins/Integrations",
  parameters: { layout: "fullscreen" },
  args: { walletDomain: "storybook.local" },
  argTypes: { walletDomain: { control: "text" } }
} satisfies Meta<WalletArgs>

export default meta

export const WalletAccountsPreview: StoryObj<WalletArgs> = {
  name: "Wallet accounts",
  render: ({ walletDomain }) =>
    renderPreviewCanvas((host) =>
      BrowserHost.mountEffect(makePreviewWalletAccounts(walletDomain), {}, host)
    )
}
