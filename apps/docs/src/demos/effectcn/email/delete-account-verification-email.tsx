import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderDeleteAccountVerificationEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/delete-account-verification"

const html = await Effect.runPromise(
  renderDeleteAccountVerificationEmail({
    url: "https://better-auth-ui.com/api/auth/delete-user/callback?token=example-token",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    email: "user@example.com",
    expirationHours: 24,
    darkMode: true,
    poweredBy: true
  })
)

export function DeleteAccountVerificationEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-delete-account-verification-email">
      <EmailFrame
        title="Delete Account Verification Preview"
        srcDoc={html}
        className="h-[680px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
