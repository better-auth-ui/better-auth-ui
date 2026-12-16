import type { Meta, StoryObj } from "@storybook/html-vite"
import { expect, waitFor, within } from "storybook/test"
import { BrowserHost } from "effect/ui/html"
import { makeOAuthClients } from "./components/auth/oauth-provider/management/index"
import { storyClientManager } from "./stories/oauth-provider/client-manager"
import { renderPreviewCanvas } from "./stories/security/preview-canvas"
import "./styles.css"

export default {
  id: "effect-ui-oauth-provider",
  title: "Effect UI Kit/Plugins/Integrations",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export const OAuthClientsPreview: StoryObj = {
  name: "OAuth clients",
  render: () =>
    renderPreviewCanvas((host) => {
      host.className = "w-full max-w-4xl"
      return BrowserHost.mountEffect(
        makeOAuthClients({
          manager: storyClientManager,
          owner: { type: "user" },
          copy: (value) => navigator.clipboard.writeText(value)
        }),
        {},
        host
      )
    }),
  play: async ({ canvasElement, userEvent }) => {
    const trigger = await within(canvasElement).findByRole("button", {
      name: "Create client"
    })
    await waitFor(() => expect(trigger).toBeEnabled())
    await userEvent.click(trigger)
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole("dialog")
    ).toBeInTheDocument()
  }
}
