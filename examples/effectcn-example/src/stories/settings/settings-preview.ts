import { BrowserHost } from "effect/ui/html"
import { Settings } from "../../components/auth/settings/settings"
import { previewAccount, renderPreviewCanvas } from "./preview-canvas"

export function renderSettingsPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(
      Settings,
      {
        ...previewAccount,
        theme: "system",
        accountHref: "#account"
      },
      host
    )
  )
}
