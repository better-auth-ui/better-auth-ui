import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderMagicLinkEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/magic-link"

const html = await Effect.runPromise(
  renderMagicLinkEmail({
    url: "https://better-auth-ui.com/auth/verify?token=example-token",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    email: "user@example.com",
    expirationMinutes: 5,
    darkMode: true,
    poweredBy: true
  })
)

export function MagicLinkEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-magic-link-email">
      <EmailFrame
        title="Magic Link Email Preview"
        srcDoc={html}
        className="h-[600px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
