import { Effect } from "effect"
import {
  RecipientListResult,
  RecipientActionResult,
  recipientCommandsLayer
} from "../../components/auth/organization/recipient-commands"

const defaultInvitation = {
  id: "sample",
  organizationName: "Billing Guild",
  role: "admin",
  createdAt: "2026-03-12T10:00:00.000Z"
}

export function makeRecipientStoryLayer(invitation = defaultInvitation) {
  let pending = true
  return recipientCommandsLayer({
    read: () =>
      Effect.sync(() =>
        RecipientListResult.Loaded({ invitations: pending ? [invitation] : [] })
      ),
    resolve: (receipt) =>
      Effect.sync(() => {
        if (!pending || receipt.invitationId !== invitation.id)
          return RecipientActionResult.NotFound()
        pending = false
        return RecipientActionResult.Confirmed({ receipt })
      })
  })
}
