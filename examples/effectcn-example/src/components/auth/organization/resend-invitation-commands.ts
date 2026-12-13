import { Context, Effect, Layer, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const target = Schema.Struct({
  organizationId: Schema.String,
  invitationId: Schema.String
})
export const InvitationResendReceipt = Schema.Struct({
  ...target.fields,
  action: Schema.Literal("resend"),
  delivery: Schema.Literals(["confirmed", "not-confirmed"])
})
export const ResendResult = UiSchema.TaggedEnum({
  Confirmed: { receipt: InvitationResendReceipt },
  SignedOut: {},
  Forbidden: {},
  NotFound: {},
  NoLongerPending: {},
  InvalidInput: {},
  Unavailable: {}
})
type Commands = {
  readonly resend: (
    input: typeof target.Type
  ) => Effect.Effect<typeof ResendResult.Type>
}
class ResendCommands extends Context.Service<ResendCommands, Commands>()(
  "organization/InvitationResend"
) {}
export const invitationResendLayer = (commands: Commands) =>
  Layer.succeed(ResendCommands, commands)

export const ResendOrganizationInvitation = Command.make(
  "organization/ResendInvitation",
  { args: target.fields },
  (input) =>
    Effect.serviceOption(ResendCommands).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(ResendResult.Unavailable()),
          onSome: (commands) => commands.resend(input)
        })
      )
    )
)
