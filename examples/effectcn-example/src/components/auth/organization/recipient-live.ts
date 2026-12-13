import { Effect, Option, Schema } from "effect"
import {
  RecipientActionResult,
  recipientCommandsLayer,
  RecipientInvitationsSchema,
  RecipientListResult,
  type RecipientReceipt,
  RecipientReceiptSchema
} from "./recipient-commands"

const endpoint = "/api/auth/organization-settings/user-invitations"
const ListPayload = Schema.Struct({ invitations: RecipientInvitationsSchema })

const request = (action?: RecipientReceipt) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(
        action === undefined ? endpoint : `${endpoint}/${action.action}`,
        {
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal,
          ...(action === undefined
            ? {}
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ invitationId: action.invitationId })
              })
        }
      )
      // Failure bodies never enter the view or its command trace.
      const payload: unknown = response.ok ? await response.json() : undefined
      return { status: response.status, payload }
    },
    catch: () => RecipientActionResult.Unavailable()
  })

const read = () =>
  Effect.match(request(), {
    onFailure: () => RecipientListResult.Unavailable(),
    onSuccess: ({ status, payload }) => {
      switch (status) {
        case 200: {
          return Option.match(
            Schema.decodeUnknownOption(ListPayload)(payload),
            {
              onSome: ({ invitations }) =>
                RecipientListResult.Loaded({ invitations }),
              onNone: () => RecipientListResult.Unavailable()
            }
          )
        }
        case 401: {
          return RecipientListResult.SignedOut()
        }
        case 403: {
          return RecipientListResult.VerificationRequired()
        }
        default: {
          return RecipientListResult.Unavailable()
        }
      }
    }
  })

const resolve = (input: RecipientReceipt) =>
  Effect.match(request(input), {
    onFailure: () => RecipientActionResult.Unavailable(),
    onSuccess: ({ status, payload }) => {
      switch (status) {
        case 200: {
          const maybeReceipt = Schema.decodeUnknownOption(
            RecipientReceiptSchema
          )(payload)
          if (
            Option.isNone(maybeReceipt) ||
            maybeReceipt.value.action !== input.action ||
            maybeReceipt.value.invitationId !== input.invitationId
          ) {
            return RecipientActionResult.Unavailable()
          }
          return RecipientActionResult.Confirmed({
            receipt: maybeReceipt.value
          })
        }
        case 400: {
          return RecipientActionResult.InvalidInput()
        }
        case 401: {
          return RecipientActionResult.SignedOut()
        }
        case 403: {
          return RecipientActionResult.VerificationRequired()
        }
        case 404: {
          return RecipientActionResult.NotFound()
        }
        case 409: {
          return RecipientActionResult.InvitationUnavailable()
        }
        default: {
          return RecipientActionResult.Unavailable()
        }
      }
    }
  })

export const recipientLiveLayer = () =>
  recipientCommandsLayer({ read, resolve })
