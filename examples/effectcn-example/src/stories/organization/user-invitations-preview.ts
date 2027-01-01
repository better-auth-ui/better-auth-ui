import { BrowserHost } from "effect/ui/html"
import { UserInvitations } from "../../components/auth/organization/user-invitations"
import { renderRecipientCanvas } from "./recipient-canvas"

export const renderUserInvitationsPreview = () =>
  renderRecipientCanvas((root) =>
    BrowserHost.mountEffect(UserInvitations, {}, root)
  )
