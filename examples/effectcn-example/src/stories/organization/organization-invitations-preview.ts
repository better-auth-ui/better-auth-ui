import { BrowserHost } from "effect/ui/html"
import { OrganizationInvitations } from "../../components/auth/organization/organization-invitations"
import { renderPeopleCanvas } from "./people-canvas"

export const renderOrganizationInvitationsPreview = () =>
  renderPeopleCanvas(
    (root) =>
      BrowserHost.mountEffect(
        OrganizationInvitations,
        { organizationId: "preview-acme" },
        root,
        { head: false }
      ),
    "roster"
  )
