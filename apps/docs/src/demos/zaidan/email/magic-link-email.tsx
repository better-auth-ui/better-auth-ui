import { EmailFrame } from "@/components/email-frame"
import { MagicLinkEmail } from "@better-auth-ui/solid/email"
import { render } from "@solidjs-email/main"

export function MagicLinkEmailDemo() {
  return (
    <EmailFrame
      title="Magic Link Email Preview"
      srcDoc={html}
      className="h-[600px]"
    />
  )
}

const html = await render(() =>
  MagicLinkEmail({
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
