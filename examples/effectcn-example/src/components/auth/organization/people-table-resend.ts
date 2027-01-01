import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import {
  ResendResult,
  InvitationResendReceipt
} from "./resend-invitation-commands"

const target = { organizationId: Schema.String, invitationId: Schema.String }
export const TableResend = UiSchema.TaggedEnum({
  Idle: {},
  Pending: target,
  Failed: target,
  Renewed: { ...target, deliveryConfirmed: Schema.Boolean }
})

export function settleTableResend(
  pending: typeof TableResend.Type,
  organizationId: string,
  invitationId: string,
  result: typeof ResendResult.Type
): typeof TableResend.Type {
  if (
    !TableResend.is("Pending")(pending) ||
    pending.organizationId !== organizationId ||
    pending.invitationId !== invitationId
  )
    return pending
  const scope = { organizationId, invitationId }
  if (!ResendResult.is("Confirmed")(result)) return TableResend.Failed(scope)
  const receipt = result.receipt
  if (
    receipt.organizationId !== organizationId ||
    receipt.invitationId !== invitationId ||
    !Schema.is(InvitationResendReceipt)(receipt)
  )
    return TableResend.Failed(scope)
  return TableResend.Renewed({
    ...scope,
    deliveryConfirmed: receipt.delivery === "confirmed"
  })
}
