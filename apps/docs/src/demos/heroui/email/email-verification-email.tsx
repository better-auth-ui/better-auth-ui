import { EmailFrame } from "@/components/email-frame"
import { EmailVerificationEmail } from "@better-auth-ui/heroui/email"
import { render } from "@react-email/render"

export function EmailVerificationEmailDemo() {
  return (
    <EmailFrame
      title="Email Verification Email Preview"
      srcDoc={html}
      className="h-[620px]"
    />
  )
}

const html = await render(
  <EmailVerificationEmail
    url="https://better-auth-ui.com/auth/verify-email?token=example-token"
    appName="Better Auth UI"
    logoURL={{
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    }}
    email="user@example.com"
    expirationMinutes={60}
    darkMode
    poweredBy
  />
)
