import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderOrganizationRolesPreview } from "./stories/organization/organization-roles-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-organization-roles",
  title: "Effect UI Kit/Plugins/Organization/Roles",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const Catalogue: StoryObj = {
  render: () => renderOrganizationRolesPreview()
}

export const Empty: StoryObj = {
  render: () => renderOrganizationRolesPreview("empty")
}

export const Denied: StoryObj = {
  render: () => renderOrganizationRolesPreview("denied")
}
