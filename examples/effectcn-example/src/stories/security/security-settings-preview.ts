import { BrowserHost } from "effect/ui/html"
import { SecuritySettings } from "../../components/auth/settings/security/security-settings"
import { renderPreviewCanvas } from "./preview-canvas"
import { previewSocialProviders } from "./security-story-layer"

export function renderSecuritySettingsPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(
      SecuritySettings,
      {
        emailAndPassword: { enabled: true, confirmPassword: true },
        socialProviders: previewSocialProviders
      },
      host
    )
  )
}
