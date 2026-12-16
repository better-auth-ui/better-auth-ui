import { BrowserHost } from "effect/ui/html"
import { UserProfile } from "../../components/auth/settings/user-profile"
import { previewProfile, renderPreviewCanvas } from "./preview-canvas"

export function renderUserProfilePreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(UserProfile, { profile: previewProfile }, host)
  )
}
