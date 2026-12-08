import { EmailFrame } from "@/components/email-frame"
import { EmailChangedEmail } from "@better-auth-ui/solid/email"
import { render } from "@solidjs-email/main"

export function EmailChangedEmailDemo() {
  return (
    <EmailFrame
      title="Email Changed Email Preview"
      srcDoc={html}
      className="h-[740px]"
    />
  )
}

const html = await render(() =>
  EmailChangedEmail({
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
