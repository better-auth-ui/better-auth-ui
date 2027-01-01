import { agentAuthPlugin } from "@better-auth-ui/core/plugins/agent-auth"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { expect, fn, within } from "storybook/test"
import { BrowserHost } from "effect/ui/html"
import { makeAgentAuthorizations } from "./components/auth/agent-auth/agent-authorizations"
import { agentAuthorizationsAdapter } from "./stories/agent-auth/adapter"
import { renderPreviewCanvas } from "./stories/security/preview-canvas"
import "./styles.css"

const revoke = fn(
  (...args: Parameters<typeof agentAuthorizationsAdapter.revoke>) =>
    agentAuthorizationsAdapter.revoke(...args)
)
export default {
  id: "effect-ui-agent-auth",
  title: "Effect UI Kit/Plugins/Integrations",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export const AgentAuthorizationsPreview: StoryObj = {
  name: "Agent authorizations",
  render: () =>
    renderPreviewCanvas((host) => {
      host.className = "w-full max-w-2xl"
      return BrowserHost.mountEffect(
        makeAgentAuthorizations(
          agentAuthPlugin({
            adapter: { ...agentAuthorizationsAdapter, revoke }
          })
        ),
        { userId: "story-user" },
        host
      )
    }),
  play: async ({ canvasElement, userEvent }) => {
    await userEvent.click(
      await within(canvasElement).findByRole("button", {
        name: "Revoke calendar.read"
      })
    )
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole("button", {
        name: "Revoke capability"
      })
    )
    await expect(revoke).toHaveBeenCalledWith("agent_storybook", [
      "calendar.read"
    ])
  }
}
