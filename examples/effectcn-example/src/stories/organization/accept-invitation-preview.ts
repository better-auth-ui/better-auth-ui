import { BrowserHost } from "effect/ui/html"
import { AcceptInvitation } from "../../components/auth/organization/accept-invitation"
import { renderRecipientCanvas } from "./recipient-canvas"

export const renderAcceptInvitationPreview = () =>
  renderRecipientCanvas((root) =>
    BrowserHost.mountEffect(
      AcceptInvitation,
      {
        invitationId: "sample",
        viewer: { name: "Demo User", email: "demo@example.test" }
      },
      root
    )
  )
