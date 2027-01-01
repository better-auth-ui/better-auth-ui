import { Array, Context, Effect, Exit, Layer, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const organization = { organizationId: Schema.String }
const target = { ...organization, invitationId: Schema.String }
export const InvitationCancellationReceipt = Schema.Struct({
  ...target,
  action: Schema.Literal("cancel")
})
export const InvitationCancellationCapability = Schema.Struct({
  ...organization,
  canCancel: Schema.Boolean
})

export const CancellationCapabilityResult = UiSchema.TaggedEnum({
  Loaded: { capability: InvitationCancellationCapability },
  Unavailable: {}
})

export const CancellationResult = UiSchema.TaggedEnum({
  Confirmed: { receipt: InvitationCancellationReceipt },
  SignedOut: {},
  Forbidden: {},
  NotFound: {},
  NoLongerPending: {},
  InvalidInput: {},
  Unavailable: {}
})

type Commands = {
  readonly read: (input: {
    readonly organizationId: string
  }) => Effect.Effect<typeof CancellationCapabilityResult.Type>
  readonly cancel: (input: {
    readonly organizationId: string
    readonly invitationId: string
  }) => Effect.Effect<typeof CancellationResult.Type>
}

class CancellationCommands extends Context.Service<
  CancellationCommands,
  Commands
>()("organization/InvitationCancellation") {}

export const invitationCancellationLayer = (commands: Commands) =>
  Layer.succeed(CancellationCommands, commands)

// Custom read-only installations need not provide sender cancellation commands.
export const ReadInvitationCancellation = Command.make(
  "organization/ReadInvitationCancellation",
  { args: organization },
  (input) =>
    Effect.serviceOption(CancellationCommands).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () =>
            Effect.succeed(CancellationCapabilityResult.Unavailable()),
          onSome: (commands) => commands.read(input)
        })
      )
    )
)

const cancelInvitation = (
  input: Omit<typeof InvitationCancellationReceipt.Type, "action">
) =>
  Effect.serviceOption(CancellationCommands).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(CancellationResult.Unavailable()),
        onSome: (commands) => commands.cancel(input)
      })
    )
  )

export const CancelOrganizationInvitation = Command.make(
  "organization/CancelInvitation",
  { args: target },
  cancelInvitation
)

export const BulkCancellationReceipts = Schema.Array(
  InvitationCancellationReceipt
)

export const CancelSelectedInvitations = Command.make(
  "organization/CancelSelectedInvitations",
  { args: { ...organization, invitationIds: Schema.Array(Schema.String) } },
  ({ organizationId, invitationIds }) =>
    Effect.forEach(
      [...new Set(invitationIds)],
      (invitationId) =>
        cancelInvitation({ organizationId, invitationId }).pipe(
          Effect.exit,
          Effect.map((exit) => {
            if (
              !Exit.isSuccess(exit) ||
              !CancellationResult.is("Confirmed")(exit.value)
            ) {
              return Option.none()
            }
            const { receipt } = exit.value
            return receipt.organizationId === organizationId &&
              receipt.invitationId === invitationId
              ? Option.some(receipt)
              : Option.none()
          })
        ),
      { concurrency: 4 }
    ).pipe(Effect.map(Array.getSomes))
)
