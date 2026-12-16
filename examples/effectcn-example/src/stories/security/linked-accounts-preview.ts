import { BrowserHost } from "effect/ui/html"
import { LinkedAccounts } from "../../components/auth/settings/security/linked-accounts"
import { renderPreviewCanvas } from "./preview-canvas"
import { previewSocialProviders } from "./security-story-layer"

export function renderLinkedAccountsPreview() {
  return renderPreviewCanvas((host) =>
    BrowserHost.mountEffect(
      LinkedAccounts,
      { socialProviders: previewSocialProviders },
      host
    )
  )
}
