import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { ResetLinkSent as ResetLinkSentView } from "./components/auth/reset-link-sent"
import { preview } from "./password-recovery-link-story-render"
import "./styles.css"

export default {
  id: "effect-ui-kit-auth-password-recovery-link",
  title: "Effect UI Kit/Components/Component states",
  parameters: { controls: { disable: true } }
} satisfies Meta

export const ResetLinkSent: StoryObj = {
  name: "Reset link sent",
  render: () =>
    preview((host) => BrowserHost.mount(ResetLinkSentView, {}, host))
}
