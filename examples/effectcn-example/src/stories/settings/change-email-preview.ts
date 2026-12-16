import { BrowserHost } from "effect/ui/html"
import { ChangeEmail } from "../../components/auth/settings/change-email-component"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderChangeEmailPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(ChangeEmail, {}, host)
  )
}
