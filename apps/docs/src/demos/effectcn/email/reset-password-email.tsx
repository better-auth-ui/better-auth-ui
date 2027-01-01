import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderResetPasswordEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/reset-password"

const html = await Effect.runPromise(
  renderResetPasswordEmail({
    url: "https://better-auth-ui.com/auth/reset-password?token=example-token",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    email: "user@example.com",
    expirationMinutes: 60,
    darkMode: true,
    poweredBy: true
  })
)

export function ResetPasswordEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-reset-password-email">
      <EmailFrame
        title="Reset Password Email Preview"
        srcDoc={html}
        className="h-[620px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
