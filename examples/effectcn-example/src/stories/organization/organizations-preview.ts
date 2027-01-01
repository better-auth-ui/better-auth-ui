import { BrowserHost } from "effect/ui/html"
import { Organizations } from "../../components/auth/organization/organizations"
import { membershipPreviewSnapshot } from "./organization-story-layer"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderOrganizationsPreview() {
  return renderPreviewCanvas(membershipPreviewSnapshot, (root) =>
    BrowserHost.mountEffect(Organizations, {}, root)
  )
}
