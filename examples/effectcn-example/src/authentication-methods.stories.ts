import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderPasskeys, renderSignIn } from "./stories/passkey/previews"
import "./styles.css"
import "./components/auth/sign-in.css"

const meta = {
  id: "effect-ui-passkey",
  title: "Effect UI Kit/Plugins/Core plugins",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const SignInPreview: StoryObj = {
  name: "Passkey sign in",
  render: renderSignIn
}

export const PasskeysPreview: StoryObj = {
  name: "Passkeys",
  render: renderPasskeys
}
