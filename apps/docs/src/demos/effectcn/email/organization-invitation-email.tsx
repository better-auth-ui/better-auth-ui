import { ComponentPreviewContainer } from "@/components/component-preview-container"
import { EmailFrame } from "@/components/email-frame"
import { Effect } from "effect"
import { renderOrganizationInvitationEmail } from "../../../../../../examples/effectcn-example/src/components/auth/email/organization-invitation"

const html = await Effect.runPromise(
  renderOrganizationInvitationEmail({
    url: "https://better-auth-ui.com/auth/accept-invitation?invitationId=example",
    email: "invitee@example.com",
    inviterName: "Jane Doe",
    inviterEmail: "jane@example.com",
    organizationName: "Acme Inc.",
    role: "member",
    appName: "Better Auth UI",
    logoURL: {
      light: "/favicon-96x96.png",
      dark: "/favicon-96x96-inverted.png"
    },
    expirationHours: 48,
    darkMode: true,
    poweredBy: true
  })
)

export function OrganizationInvitationEmailPreview() {
  return (
    <ComponentPreviewContainer name="effectcn-organization-invitation-email">
      <EmailFrame
        title="Organization Invitation Email Preview"
        srcDoc={html}
        className="h-[840px] rounded-xl"
      />
    </ComponentPreviewContainer>
  )
}
