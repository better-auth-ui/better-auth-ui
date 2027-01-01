import { Effect, Option, Schema } from "effect"
import {
  CancellationCapabilityResult,
  CancellationResult,
  InvitationCancellationCapability,
  invitationCancellationLayer,
  InvitationCancellationReceipt
} from "./cancel-invitation-commands"

const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

const request = (
  organizationId: string,
  signal: AbortSignal,
  invitationId?: string
) =>
  fetch(
    `/api/auth/organization-settings/people/${encodeURIComponent(organizationId)}/cancel-invitation`,
    {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
      ...(invitationId === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ invitationId })
          })
    }
  )

const decodeCapability = Schema.decodeUnknownOption(
  InvitationCancellationCapability
)
const decodeReceipt = Schema.decodeUnknownOption(InvitationCancellationReceipt)

export const invitationCancellationLive = () =>
  invitationCancellationLayer({
    read: ({ organizationId }) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validId(organizationId)) {
            return CancellationCapabilityResult.Unavailable()
          }
          const response = await request(organizationId, signal)
          if (response.status !== 200) {
            return CancellationCapabilityResult.Unavailable()
          }
          const capability = decodeCapability(await response.json())
          return Option.isSome(capability) &&
            capability.value.organizationId === organizationId
            ? CancellationCapabilityResult.Loaded({
                capability: capability.value
              })
            : CancellationCapabilityResult.Unavailable()
        },
        catch: () => CancellationCapabilityResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed)),
    cancel: ({ organizationId, invitationId }) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validId(organizationId) || !validId(invitationId)) {
            return CancellationResult.InvalidInput()
          }
          const response = await request(organizationId, signal, invitationId)
          switch (response.status) {
            case 400: {
              return CancellationResult.InvalidInput()
            }
            case 401: {
              return CancellationResult.SignedOut()
            }
            case 403: {
              return CancellationResult.Forbidden()
            }
            case 404: {
              return CancellationResult.NotFound()
            }
            case 409: {
              return CancellationResult.NoLongerPending()
            }

            case 200: {
              const receipt = decodeReceipt(await response.json())
              return Option.isSome(receipt) &&
                receipt.value.organizationId === organizationId &&
                receipt.value.invitationId === invitationId
                ? CancellationResult.Confirmed({ receipt: receipt.value })
                : CancellationResult.Unavailable()
            }
            default: {
              return CancellationResult.Unavailable()
            }
          }
        },
        catch: () => CancellationResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed))
  })
