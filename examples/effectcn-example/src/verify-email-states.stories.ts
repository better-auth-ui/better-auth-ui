import type { Meta, StoryObj } from "@storybook/html-vite"
import type { VerifyEmailProps } from "./components/auth/verify-email"
import { render } from "./verify-email-story-render"

const meta = {
  id: "effect-ui-kit-verify-email",
  title: "Effect UI Kit/Components/Component states/Verify email",
  render,
  parameters: { layout: "fullscreen" }
} satisfies Meta<VerifyEmailProps>

export default meta
export const PendingEmail: StoryObj<VerifyEmailProps> = {
  args: { pending: true, inboxDomain: "gmail.com" }
}
