import type { Meta, StoryObj } from "@storybook/html-vite"
import {
  renderChallengePreview,
  renderSettingsPreview
} from "./stories/two-factor/previews"
import "./styles.css"

const meta = {
  id: "security-two-factor",
  title: "Effect UI Kit/Plugins/Advanced authentication",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const Settings: StoryObj = {
  name: "Two-factor settings",
  render: renderSettingsPreview
}
export const Challenge: StoryObj = {
  name: "Two-factor challenge",
  render: renderChallengePreview
}
