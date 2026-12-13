import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderEmailVerificationEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/email-verification"

const html = await Effect.runPromise(
  renderEmailVerificationEmail({
    url: "https://better-auth-ui.com/auth/verify-email?token=example-token",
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

export function EmailVerificationEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-email-verification-email">
      <EmailFrame
        title="Email Verification Email Preview"
        srcDoc={html}
        className="h-[620px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
