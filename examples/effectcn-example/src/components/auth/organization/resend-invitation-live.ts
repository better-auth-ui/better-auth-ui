import { Effect, Option, Schema } from "effect"
import {
  InvitationResendReceipt,
  invitationResendLayer,
  ResendResult
} from "./resend-invitation-commands"

const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)
const decodeReceipt = Schema.decodeUnknownOption(InvitationResendReceipt)
export const invitationResendLive = () =>
  invitationResendLayer({
    resend: ({ organizationId, invitationId }) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validId(organizationId) || !validId(invitationId)) {
            return ResendResult.InvalidInput()
          }
          const response = await fetch(
            `/api/auth/organization-settings/people/${encodeURIComponent(organizationId)}/resend-invitation`,
            {
              method: "POST",
              credentials: "same-origin",
              redirect: "error",
              cache: "no-store",
              signal,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ invitationId })
            }
          )
          switch (response.status) {
            case 400: {
              return ResendResult.InvalidInput()
            }
            case 401: {
              return ResendResult.SignedOut()
            }
            case 403: {
              return ResendResult.Forbidden()
            }
            case 404: {
              return ResendResult.NotFound()
            }
            case 409: {
              return ResendResult.NoLongerPending()
            }

            case 200: {
              const receipt = decodeReceipt(await response.json())
              return Option.isSome(receipt) &&
                receipt.value.organizationId === organizationId &&
                receipt.value.invitationId === invitationId
                ? ResendResult.Confirmed({ receipt: receipt.value })
                : ResendResult.Unavailable()
            }
            default: {
              return ResendResult.Unavailable()
            }
          }
        },
        catch: () => ResendResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed))
  })
