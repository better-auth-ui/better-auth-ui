import { EmailFrame } from "@/components/email-frame"
import { PasswordChangedEmail } from "@better-auth-ui/solid/email"
import { render } from "@solidjs-email/main"

export function PasswordChangedEmailDemo() {
  return (
    <EmailFrame
      title="Password Changed Email Preview"
      srcDoc={html}
      className="h-[720px]"
    />
  )
}

const html = await render(() =>
  PasswordChangedEmail({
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
