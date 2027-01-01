import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderChangeEmailConfirmationEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/change-email-confirmation"

const html = await Effect.runPromise(
  renderChangeEmailConfirmationEmail({
    url: "https://better-auth-ui.com/api/auth/change-email/verify?token=example-token",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    currentEmail: "current@example.com",
    newEmail: "new@example.com",
    expirationMinutes: 60,
    darkMode: true,
    poweredBy: true
  })
)

export function ChangeEmailConfirmationEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-change-email-confirmation-email">
      <EmailFrame
        title="Change Email Confirmation Preview"
        srcDoc={html}
        className="h-[680px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
