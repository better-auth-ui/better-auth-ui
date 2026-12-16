import { BrowserHost } from "effect/ui/html"
import { OrganizationMembers } from "../../components/auth/organization/organization-members"
import { renderPeopleCanvas } from "./people-canvas"

export const renderOrganizationMembersPreview = () =>
  renderPeopleCanvas(
    (root) =>
      BrowserHost.mountEffect(
        OrganizationMembers,
        { organizationId: "preview-acme" },
        root,
        { head: false }
      ),
    "roster"
  )
