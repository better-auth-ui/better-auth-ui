import { BrowserHost } from "effect/ui/html"
import { AccountSettings } from "../../components/auth/settings/account-settings"
import { previewAccount, renderPreviewCanvas } from "./preview-canvas"

export function renderAccountSettingsPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(
      AccountSettings,
      { ...previewAccount, theme: "system" },
      host
    )
  )
}
