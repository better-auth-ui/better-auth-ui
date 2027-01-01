import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderEmailChangedEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/email-changed"

const html = await Effect.runPromise(
  renderEmailChangedEmail({
    oldEmail: "old@example.com",
    newEmail: "new@example.com",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    supportEmail: "support@example.com",
    revertURL: "https://better-auth-ui.com/revert-email",
    darkMode: true,
    poweredBy: true
  })
)

export function EmailChangedEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-email-changed-email">
      <EmailFrame
        title="Email Changed Email Preview"
        srcDoc={html}
        className="h-[740px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
