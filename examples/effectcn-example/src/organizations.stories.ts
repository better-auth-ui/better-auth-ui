import { renderAcceptInvitationPreview } from "./stories/organization/accept-invitation-preview"
import { renderUserInvitationsPreview } from "./stories/organization/user-invitations-preview"
import { renderOrganizationPeoplePreview } from "./stories/organization/organization-people-preview"
import { renderOrganizationMembersPreview } from "./stories/organization/organization-members-preview"
import { renderOrganizationInvitationsPreview } from "./stories/organization/organization-invitations-preview"
import {
  renderInviteMemberDialogPreview,
  renderMultipleRoleInviteMemberDialogPreview,
  renderSingleRoleInviteMemberDialogPreview
} from "./stories/organization/invite-member-dialog-preview"
import { renderChangeOrganizationLogoPreview } from "./stories/organization/change-organization-logo-preview"
import { renderOrganizationProfilePreview } from "./stories/organization/organization-profile-preview"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { renderCreateOrganizationDialogPreview } from "./stories/organization/create-organization-dialog-preview"
import { renderOrganizationsSettingsPreview } from "./stories/organization/organizations-settings-preview"
import { renderOrganizationsPreview } from "./stories/organization/organizations-preview"
import { renderOrganizationSettingsPreview } from "./stories/organization/organization-settings-preview"
import { renderOrganizationShellPreview } from "./stories/organization/organization-shell-preview"
import { renderOrganizationSwitcherPreview } from "./stories/organization/organization-switcher-preview"
import {
  renderDeleteOrganizationDialogPreview,
  renderLeaveOrganizationDialogPreview,
  renderOrganizationDangerZonePreview
} from "./stories/organization/lifecycle-preview"
import "./styles.css"

const meta = {
  id: "effect-ui-kit-organizations",
  title: "Effect UI Kit/Plugins/Organization",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const Organizations: StoryObj = {
  render: renderOrganizationsPreview
}

export const OrganizationsSettings: StoryObj = {
  name: "Organizations settings",
  render: renderOrganizationsSettingsPreview
}

export const CreateOrganizationDialog: StoryObj = {
  name: "Create organization dialog",
  render: renderCreateOrganizationDialogPreview
}

export const OrganizationSwitcher: StoryObj = {
  name: "Organization switcher",
  render: renderOrganizationSwitcherPreview
}

export const Organization: StoryObj = {
  render: renderOrganizationShellPreview
}

export const OrganizationSettings: StoryObj = {
  name: "Organization settings",
  render: renderOrganizationSettingsPreview
}

export const OrganizationProfile: StoryObj = {
  name: "Organization profile",
  render: renderOrganizationProfilePreview
}

export const ChangeOrganizationLogo: StoryObj = {
  name: "Change organization logo",
  render: renderChangeOrganizationLogoPreview
}

export const OrganizationDangerZone: StoryObj = {
  name: "Organization danger zone",
  render: renderOrganizationDangerZonePreview
}

export const OrganizationPeople: StoryObj = {
  name: "Organization people",
  render: renderOrganizationPeoplePreview
}

export const OrganizationMembers: StoryObj = {
  name: "Organization members",
  render: renderOrganizationMembersPreview
}

export const OrganizationInvitations: StoryObj = {
  name: "Organization invitations",
  render: renderOrganizationInvitationsPreview
}

export const InviteMemberDialog: StoryObj<{ roleMode: "single" | "fixed" }> = {
  name: "Invite member dialog",
  args: { roleMode: "single" },
  argTypes: {
    roleMode: {
      control: "radio",
      options: ["single", "fixed"],
      description: "Choose between a single role selector and fixed Member."
    }
  },
  render: ({ roleMode }) =>
    roleMode === "fixed"
      ? renderInviteMemberDialogPreview()
      : renderSingleRoleInviteMemberDialogPreview()
}

export const InviteMemberDialogMultipleRoles: StoryObj = {
  name: "Invite member dialog (multiple roles)",
  render: renderMultipleRoleInviteMemberDialogPreview
}

export const LeaveOrganizationDialog: StoryObj = {
  name: "Leave organization dialog",
  render: renderLeaveOrganizationDialogPreview
}

export const DeleteOrganizationDialog: StoryObj = {
  name: "Delete organization dialog",
  render: renderDeleteOrganizationDialogPreview
}

export const UserInvitations: StoryObj = {
  name: "User invitations",
  render: renderUserInvitationsPreview
}

export const AcceptInvitation: StoryObj = {
  name: "Accept invitation",
  render: renderAcceptInvitationPreview
}
