import { Context, Effect, Layer, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { OrganizationInvitationRoleSchema } from "./people-commands"

export type MemberRole = typeof OrganizationInvitationRoleSchema.Type
const target = { organizationId: Schema.String, memberId: Schema.String }
export const MemberRoleTarget = Schema.Struct(target)
export const MemberRoles = Schema.Array(OrganizationInvitationRoleSchema).check(
  Schema.isMinLength(1),
  Schema.isUnique()
)
const update = { ...target, roles: MemberRoles }
export const MemberRoleReceipt = Schema.Struct(update)
export const MemberRoleCapability = Schema.Struct({
  ...update,
  assignableRoles: MemberRoles,
  ownerRequired: Schema.Boolean,
  allowMultipleRoles: Schema.Boolean
}).check(
  Schema.makeFilter(
    ({ roles, assignableRoles, ownerRequired }) =>
      (roles.every((role) => assignableRoles.includes(role)) &&
        (!ownerRequired || roles.includes("owner"))) ||
      "Role capability must include all current roles and identify a protected owner"
  )
)

export const MemberRoleRead = UiSchema.TaggedEnum({
  Loaded: { capability: MemberRoleCapability },
  Denied: {},
  Unavailable: {}
})

export const MemberRoleUpdate = UiSchema.TaggedEnum({
  Confirmed: { receipt: MemberRoleReceipt },
  Denied: {},
  LastOwner: {},
  InvalidInput: {},
  Unavailable: {}
})

export const matchesMemberRoleTarget = (
  scope: typeof MemberRoleTarget.Type,
  candidate: typeof MemberRoleTarget.Type
) =>
  scope.organizationId === candidate.organizationId &&
  scope.memberId === candidate.memberId

export const sameMemberRoles = (
  left: readonly MemberRole[],
  right: readonly MemberRole[]
) =>
  left.length === right.length &&
  left.every((role, index) => role === right[index])

type Commands = {
  readonly read: (
    input: typeof MemberRoleTarget.Type
  ) => Effect.Effect<typeof MemberRoleRead.Type>
  readonly update: (
    input: typeof MemberRoleReceipt.Type
  ) => Effect.Effect<typeof MemberRoleUpdate.Type>
}

class MemberRoleCommands extends Context.Service<
  MemberRoleCommands,
  Commands
>()("organization/MemberRoleCommands") {}

export const memberRoleCommandsLayer = (commands: Commands) =>
  Layer.succeed(MemberRoleCommands, commands)

export const ReadMemberRole = Command.make(
  "organization/ReadMemberRole",
  { args: target },
  (input) =>
    Effect.serviceOption(MemberRoleCommands).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(MemberRoleRead.Unavailable()),
          onSome: (commands) => commands.read(input)
        })
      )
    )
)

export const UpdateMemberRole = Command.make(
  "organization/UpdateMemberRole",
  { args: update },
  (input) =>
    Effect.serviceOption(MemberRoleCommands).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(MemberRoleUpdate.Unavailable()),
          onSome: (commands) => commands.update(input)
        })
      )
    )
)
