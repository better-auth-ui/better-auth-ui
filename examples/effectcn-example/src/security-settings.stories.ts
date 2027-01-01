import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderActiveSessionsPreview } from "./stories/security/active-sessions-preview"
import { renderChangePasswordPreview } from "./stories/security/change-password-preview"
import { renderLinkedAccountsPreview } from "./stories/security/linked-accounts-preview"
import { renderSecuritySettingsPreview } from "./stories/security/security-settings-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-security-settings",
  title: "Effect UI Kit/Components/Account settings",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const SecuritySettings: StoryObj = {
  name: "Security settings",
  render: renderSecuritySettingsPreview
}
export const ChangePassword: StoryObj = {
  name: "Change password",
  render: renderChangePasswordPreview
}
export const LinkedAccounts: StoryObj = {
  name: "Linked accounts",
  render: renderLinkedAccountsPreview
}
export const ActiveSessions: StoryObj = {
  name: "Active sessions",
  render: renderActiveSessionsPreview
}
