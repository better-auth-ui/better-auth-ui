import { BrowserHost } from "effect/ui/html"
import { CreateOrganizationDialog } from "../../components/auth/organization/create-organization-dialog"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderCreateOrganizationDialogPreview() {
  return renderPreviewCanvas(false, (root) =>
    BrowserHost.mountEffect(CreateOrganizationDialog, {}, root)
  )
}
