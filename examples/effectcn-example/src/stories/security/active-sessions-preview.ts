import { BrowserHost } from "effect/ui/html"
import { ActiveSessions } from "../../components/auth/settings/security/active-sessions"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderActiveSessionsPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(ActiveSessions, {}, host)
  )
}
