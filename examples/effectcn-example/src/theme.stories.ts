import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderThemePreview } from "./stories/theme/theme-preview"
import "./styles.css"

export default {
  id: "effect-ui-theme",
  title: "Effect UI Kit/Plugins/Core plugins",
  parameters: { controls: { disable: true } }
} satisfies Meta

export const UserButton: StoryObj = { render: () => renderThemePreview("menu") }
export const Appearance: StoryObj = {
  render: () => renderThemePreview("appearance")
}
