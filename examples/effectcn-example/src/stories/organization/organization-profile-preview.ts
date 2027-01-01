import { BrowserHost } from "effect/ui/html"
import { OrganizationProfile } from "../../components/auth/organization/organization-profile"
import { renderProfileCanvas } from "./profile-canvas"

export const renderOrganizationProfilePreview = () =>
  renderProfileCanvas((root) =>
    BrowserHost.mountEffect(
      OrganizationProfile,
      { organizationId: "preview-acme" },
      root
    )
  )
