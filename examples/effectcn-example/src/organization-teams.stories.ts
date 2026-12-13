import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderOrganizationTeamsPreview } from "./stories/organization/organization-teams-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-organization-teams",
  title: "Effect UI Kit/Plugins/Organization/Teams",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const Catalogue: StoryObj = {
  render: () => renderOrganizationTeamsPreview()
}

export const Empty: StoryObj = {
  render: () => renderOrganizationTeamsPreview("empty")
}

export const Denied: StoryObj = {
  render: () => renderOrganizationTeamsPreview("denied")
}
