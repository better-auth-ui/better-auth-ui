import { Array, type Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const RecipientInvitationSchema = Schema.Struct({
  id: Schema.String,
  organizationName: Schema.String,
  role: Schema.String,
  createdAt: Schema.String
})
export type RecipientInvitation = typeof RecipientInvitationSchema.Type

export const RecipientRoleLabels = Schema.Record(Schema.String, Schema.String)

const optionalLabel = Schema.optionalKey(Schema.String)

export const recipientLocalizationFields = {
  accept: optionalLabel,
  rejectInvitation: optionalLabel,
  member: optionalLabel,
  admin: optionalLabel,
  owner: optionalLabel
}

const RecipientLocalizationSchema = Schema.Struct(recipientLocalizationFields)
type RecipientLocalization = typeof RecipientLocalizationSchema.Type

type RecipientRoleLabelOptions = {
  readonly roles?: typeof RecipientRoleLabels.Type
  readonly localization?: RecipientLocalization
}

const singleRoleLabel = (role: string, options: RecipientRoleLabelOptions) => {
  const { roles, localization } = options
  if (roles !== undefined) {
    return Object.hasOwn(roles, role) ? (roles[role] ?? role) : role
  }
  switch (role) {
    case "member": {
      return localization?.member ?? "Member"
    }
    case "admin": {
      return localization?.admin ?? "Admin"
    }
    case "owner": {
      return localization?.owner ?? "Owner"
    }
    default: {
      return role
    }
  }
}

export const recipientRoleLabel = (
  role: string,
  options: RecipientRoleLabelOptions
) =>
  role.includes(",")
    ? Array.map(role.split(","), (token) =>
        singleRoleLabel(token.trim(), options)
      ).join(", ")
    : singleRoleLabel(role, options)

export const RecipientInvitationsSchema = Schema.Array(
  RecipientInvitationSchema
)

const RecipientActionSchema = Schema.Literals(["accept", "reject"])
export type RecipientAction = typeof RecipientActionSchema.Type

const actionArgs = {
  action: RecipientActionSchema,
  invitationId: Schema.String
}
export const RecipientReceiptSchema = Schema.Struct(actionArgs)
export type RecipientReceipt = typeof RecipientReceiptSchema.Type

const failures = {
  SignedOut: {},
  VerificationRequired: {},
  Unavailable: {}
}

export const RecipientListResult = UiSchema.TaggedEnum({
  Loaded: { invitations: RecipientInvitationsSchema },
  ...failures
})

export const RecipientActionResult = UiSchema.TaggedEnum({
  Confirmed: { receipt: RecipientReceiptSchema },
  NotFound: {},
  InvitationUnavailable: {},
  InvalidInput: {},
  ...failures
})

export class ReadRecipientInvitations extends Command.Service<ReadRecipientInvitations>()(
  "organization/ReadRecipientInvitations",
  { success: RecipientListResult }
) {}

export class ResolveRecipientInvitation extends Command.Service<ResolveRecipientInvitation>()(
  "organization/ResolveRecipientInvitation",
  { args: actionArgs, success: RecipientActionResult }
) {}

export type RecipientCommands = {
  readonly read: () => Effect.Effect<typeof RecipientListResult.Type>
  readonly resolve: (
    input: RecipientReceipt
  ) => Effect.Effect<typeof RecipientActionResult.Type>
}

export const recipientCommandsLayer = (commands: RecipientCommands) =>
  Layer.mergeAll(
    ReadRecipientInvitations.toLayer(commands.read),
    ResolveRecipientInvitation.toLayer(commands.resolve)
  )
