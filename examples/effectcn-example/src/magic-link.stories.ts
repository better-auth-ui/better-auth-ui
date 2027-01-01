import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderMagicLink } from "./stories/magic-link/preview"
import "./styles.css"

export default {
  id: "effect-ui-magic-link",
  title: "Effect UI Kit/Plugins/Core plugins",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export const Preview: StoryObj = {
  name: "Magic link",
  render: renderMagicLink
}
