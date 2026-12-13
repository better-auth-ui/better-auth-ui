import { BrowserHost } from "effect/ui/html"
import { ChangePassword } from "../../components/auth/settings/security/change-password"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderChangePasswordPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(ChangePassword, { confirmPassword: true }, host)
  )
}
