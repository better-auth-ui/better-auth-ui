import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderNewDeviceEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/new-device"

const html = await Effect.runPromise(
  renderNewDeviceEmail({
    userEmail: "user@example.com",
    deviceInfo: {
      browser: "Chrome 120.0",
      os: "macOS 14.2",
      location: "San Francisco, CA",
      ipAddress: "192.168.1.1",
      timestamp: "January 15, 2024 at 3:30 PM"
    },
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    supportEmail: "support@example.com",
    secureAccountLink: "https://better-auth-ui.com/secure-account",
    darkMode: true,
    poweredBy: true
  })
)

export function NewDeviceEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-new-device-email">
      <EmailFrame
        title="New Device Email Preview"
        srcDoc={html}
        className="h-[840px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
