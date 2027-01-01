import { Effect } from "effect"
import { BrowserHost } from "effect/ui/html"
import { mountChallengeCard } from "../../components/auth/security-two-factor-challenge/challenge-card"
import { SubmitTwoFactorChange } from "../../components/auth/security-two-factor/dialog"
import {
  TwoFactorSettings,
  TwoFactorStatus
} from "../../components/auth/security-two-factor/two-factor-settings"
import { renderPreviewCanvas } from "../security/preview-canvas"

function previewBody(host: HTMLElement, message: string) {
  const notice = document.createElement("p")
  notice.className = "mb-4 text-sm text-muted-foreground"
  notice.textContent = message
  const body = document.createElement("div")
  host.append(notice, body)
  return body
}

export function renderSettingsPreview() {
  return renderPreviewCanvas((host) => {
    const body = previewBody(
      host,
      "Preview only. Use sample input, not your password. Changes are never submitted."
    )
    return BrowserHost.mountEffect(TwoFactorSettings, {}, body).pipe(
      Effect.provideService(TwoFactorStatus, Effect.succeed("disabled")),
      Effect.provideService(SubmitTwoFactorChange, () => Promise.resolve(400))
    )
  })
}

export function renderChallengePreview() {
  return renderPreviewCanvas((host) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const body = previewBody(
          host,
          "Preview only. Use sample input. No code is verified and no email is sent."
        )
        const dispose = mountChallengeCard(
          body,
          ["totp", "otp", "backup-code"],
          {
            signInPath: "#",
            sendEmail: () => Promise.resolve(false),
            verify: () => Promise.resolve("invalid"),
            confirmed: () => {},
            abandon: () => {}
          }
        )
        // There is no sign-in route or pending session inside the embedded story.
        body.querySelector("a")?.remove()
        return dispose
      }),
      (dispose) => Effect.sync(dispose)
    )
  )
}
