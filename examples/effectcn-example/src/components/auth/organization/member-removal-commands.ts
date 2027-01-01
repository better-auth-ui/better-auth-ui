import { Context, Effect, Exit, Layer, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const target = { organizationId: Schema.String, memberId: Schema.String }
export const MemberRemovalTarget = Schema.Struct(target)
export const MemberRemovalCapability = Schema.Struct({
  ...target,
  canRemove: Schema.Boolean
})
export const MemberRemovalReceipt = Schema.Struct({
  ...target,
  action: Schema.Literal("remove")
})

export const MemberRemovalRead = UiSchema.TaggedEnum({
  Loaded: { capability: MemberRemovalCapability },
  Denied: {},
  Unavailable: {}
})
export const MemberRemovalResult = UiSchema.TaggedEnum({
  Confirmed: { receipt: MemberRemovalReceipt },
  Denied: {},
  Unavailable: {}
})

export const matchesMemberRemovalTarget = (
  scope: typeof MemberRemovalTarget.Type,
  candidate: typeof MemberRemovalTarget.Type
) =>
  scope.organizationId === candidate.organizationId &&
  scope.memberId === candidate.memberId

type Commands = {
  readonly read: (
    input: typeof MemberRemovalTarget.Type
  ) => Effect.Effect<typeof MemberRemovalRead.Type>
  readonly remove: (
    input: typeof MemberRemovalTarget.Type
  ) => Effect.Effect<typeof MemberRemovalResult.Type>
}
class MemberRemovalCommands extends Context.Service<
  MemberRemovalCommands,
  Commands
>()("organization/MemberRemovalCommands") {}

export const memberRemovalCommandsLayer = (commands: Commands) =>
  Layer.succeed(MemberRemovalCommands, commands)

const read = (input: typeof MemberRemovalTarget.Type) =>
  Effect.serviceOption(MemberRemovalCommands).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(MemberRemovalRead.Unavailable()),
        onSome: (commands) => commands.read(input)
      })
    )
  )

const remove = (input: typeof MemberRemovalTarget.Type) =>
  Effect.serviceOption(MemberRemovalCommands).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(MemberRemovalResult.Unavailable()),
        onSome: (commands) => commands.remove(input)
      })
    )
  )

export const ReadMemberRemoval = Command.make(
  "organization/ReadMemberRemoval",
  { args: target },
  read
)
export const RemoveOrganizationMember = Command.make(
  "organization/RemoveMember",
  { args: target },
  remove
)

export const BulkMemberRemovalResult = UiSchema.TaggedEnum({
  Removed: { receipt: MemberRemovalReceipt },
  Denied: { memberId: Schema.String },
  Unconfirmed: { memberId: Schema.String }
})
export const BulkMemberRemovalResults = Schema.Array(BulkMemberRemovalResult)

const removeIfAllowed = (input: typeof MemberRemovalTarget.Type) =>
  Effect.gen(function* () {
    const { memberId } = input
    const permission = yield* read(input)
    if (MemberRemovalRead.is("Denied")(permission))
      return BulkMemberRemovalResult.Denied({ memberId })
    if (
      !MemberRemovalRead.is("Loaded")(permission) ||
      !matchesMemberRemovalTarget(input, permission.capability)
    ) {
      return BulkMemberRemovalResult.Unconfirmed({ memberId })
    }
    if (!permission.capability.canRemove)
      return BulkMemberRemovalResult.Denied({ memberId })
    const result = yield* remove(input)
    if (MemberRemovalResult.is("Denied")(result))
      return BulkMemberRemovalResult.Denied({ memberId })
    if (
      !MemberRemovalResult.is("Confirmed")(result) ||
      !matchesMemberRemovalTarget(input, result.receipt)
    ) {
      return BulkMemberRemovalResult.Unconfirmed({ memberId })
    }
    return BulkMemberRemovalResult.Removed({ receipt: result.receipt })
  })

export const RemoveSelectedMembers = Command.make(
  "organization/RemoveSelectedMembers",
  {
    args: {
      organizationId: Schema.String,
      memberIds: Schema.Array(Schema.String)
    }
  },
  ({ organizationId, memberIds }) =>
    Effect.forEach(
      [...new Set(memberIds)],
      (memberId) =>
        removeIfAllowed({ organizationId, memberId }).pipe(
          Effect.exit,
          Effect.map((exit) =>
            Exit.isSuccess(exit)
              ? exit.value
              : BulkMemberRemovalResult.Unconfirmed({ memberId })
          )
        ),
      { concurrency: 4 }
    )
)
