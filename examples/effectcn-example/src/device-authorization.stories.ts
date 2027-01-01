import type { Meta, StoryObj } from "@storybook/html-vite"
import { mountPreview } from "./stories/device-authorization/inline-preview"
import { renderPreviewCanvas } from "./stories/settings/preview-canvas"
import "./styles.css"

export default {
  id: "effect-ui-device-authorization",
  title: "Effect UI Kit/Plugins/Advanced authentication",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export const Preview: StoryObj = {
  name: "Device authorization",
  render: () => {
    const canvas = renderPreviewCanvas((host) =>
      mountPreview(host, () => {
        window.location.reload()
      })
    )
    canvas.className =
      "flex min-h-[350px] w-full items-center justify-center bg-white p-4 text-foreground sm:p-10 dark:bg-black"
    return canvas
  }
}
