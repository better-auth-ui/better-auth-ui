import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderTeamSwitcherPreview } from "./stories/organization/team-switcher-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-team-switcher",
  title: "Effect UI Kit/Plugins/Organization/Team switcher",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const TeamSwitcher: StoryObj = {
  render: () => renderTeamSwitcherPreview()
}

export const Empty: StoryObj = {
  render: () => renderTeamSwitcherPreview(true)
}
