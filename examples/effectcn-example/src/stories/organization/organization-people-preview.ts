import { BrowserHost } from "effect/ui/html"
import { OrganizationPeople } from "../../components/auth/organization/organization-people"
import { renderPeopleCanvas } from "./people-canvas"

export const renderOrganizationPeoplePreview = () =>
  renderPeopleCanvas(
    (root) =>
      BrowserHost.mountEffect(
        OrganizationPeople,
        { organizationId: "preview-acme" },
        root,
        { head: false }
      ),
    "roster"
  )
