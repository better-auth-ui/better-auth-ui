import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderPasswordChangedEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/password-changed"

const html = await Effect.runPromise(
  renderPasswordChangedEmail({
    email: "user@example.com",
    timestamp: "January 15, 2024 at 3:30 PM",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    supportEmail: "support@example.com",
    secureAccountURL: "https://better-auth-ui.com/secure-account",
    darkMode: true,
    poweredBy: true
  })
)

export function PasswordChangedEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-password-changed-email">
      <EmailFrame
        title="Password Changed Email Preview"
        srcDoc={html}
        className="h-[720px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
