import { BrowserHost } from "effect/ui/html"
import { ChangeOrganizationLogo } from "../../components/auth/organization/change-organization-logo"
import { renderProfileCanvas } from "./profile-canvas"

export const renderChangeOrganizationLogoPreview = () =>
  renderProfileCanvas((root) =>
    BrowserHost.mountEffect(
      ChangeOrganizationLogo,
      { organizationId: "preview-acme" },
      root
    )
  )
