import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderOtpEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/otp"

const html = await Effect.runPromise(
  renderOtpEmail({
    verificationCode: "123456",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    email: "user@example.com",
    expirationMinutes: 10,
    darkMode: true,
    poweredBy: true
  })
)

export function OtpEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-otp-email">
      <EmailFrame
        title="One-Time Password Email Preview"
        srcDoc={html}
        className="h-[620px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
