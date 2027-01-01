import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderAccountSettingsPreview } from "./stories/settings/account-settings-preview"
import { renderChangeEmailPreview } from "./stories/settings/change-email-preview"
import { renderSettingsPreview } from "./stories/settings/settings-preview"
import { renderUserProfilePreview } from "./stories/settings/user-profile-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-settings",
  title: "Effect UI Kit/Components/Account settings",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const Settings: StoryObj = { render: renderSettingsPreview }
export const AccountSettings: StoryObj = {
  name: "Account settings",
  render: renderAccountSettingsPreview
}
export const UserProfile: StoryObj = {
  name: "User profile",
  render: renderUserProfilePreview
}
export const ChangeEmail: StoryObj = {
  name: "Change email",
  render: renderChangeEmailPreview
}
