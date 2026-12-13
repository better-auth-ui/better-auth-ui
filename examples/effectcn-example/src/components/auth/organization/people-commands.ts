import { Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const OrganizationMemberSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  role: Schema.String
})
export type OrganizationMember = typeof OrganizationMemberSchema.Type

export const OrganizationInvitationSchema = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  role: Schema.String,
  status: Schema.String,
  createdAt: Schema.String,
  canResend: Schema.optionalKey(Schema.Boolean)
})
export type OrganizationInvitation = typeof OrganizationInvitationSchema.Type

export const OrganizationInvitationRoleSchema = Schema.Literals([
  "member",
  "admin",
  "owner"
])
export type OrganizationInvitationRole =
  typeof OrganizationInvitationRoleSchema.Type

const memberPageBounds = {
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
}

export const OrganizationMemberPageRequestSchema = Schema.Struct({
  ...memberPageBounds,
  role: Schema.optionalKey(OrganizationInvitationRoleSchema),
  sortDirection: Schema.optionalKey(Schema.Literals(["asc", "desc"]))
})
export type OrganizationMemberPageRequest =
  typeof OrganizationMemberPageRequestSchema.Type

export const OrganizationMemberPageSchema = Schema.Struct({
  ...memberPageBounds,
  total: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
})
export type OrganizationMemberPage = typeof OrganizationMemberPageSchema.Type

export const OrganizationPeopleSnapshotSchema = Schema.Struct({
  organizationId: Schema.String,
  members: Schema.Array(OrganizationMemberSchema),
  memberPage: Schema.optionalKey(OrganizationMemberPageSchema),
  viewerMembership: Schema.optionalKey(
    Schema.Struct({ id: Schema.String, canLeave: Schema.Boolean })
  ),
  invitations: Schema.Array(OrganizationInvitationSchema),
  canInvite: Schema.Boolean,
  assignableRoles: Schema.optionalKey(
    Schema.Array(OrganizationInvitationRoleSchema)
  ),
  allowMultipleRoles: Schema.optionalKey(Schema.Literal(true)),
  capacity: Schema.optionalKey(
    Schema.Struct({
      membershipFull: Schema.optionalKey(Schema.Boolean),
      invitationLimitReached: Schema.optionalKey(Schema.Boolean)
    })
  )
}).check(
  Schema.makeFilter(
    ({ allowMultipleRoles, assignableRoles }) =>
      allowMultipleRoles !== true ||
      assignableRoles !== undefined ||
      "Multiple-role invitations require assignable roles"
  )
)
export type OrganizationPeopleSnapshot =
  typeof OrganizationPeopleSnapshotSchema.Type

export const InvitationReceiptSchema = Schema.Struct({
  organizationId: Schema.String,
  invitation: OrganizationInvitationSchema
})
export type InvitationReceipt = typeof InvitationReceiptSchema.Type

export const PeopleSnapshot = Schema.Redacted(OrganizationPeopleSnapshotSchema)
export const InvitationReceiptData = Schema.Redacted(InvitationReceiptSchema)

const unavailable = {
  SignedOut: {},
  Forbidden: {},
  NotFound: {},
  Unavailable: {}
}

export const PeopleResult = UiSchema.TaggedEnum({
  Loaded: { snapshot: PeopleSnapshot },
  ...unavailable
})

export const InvitationResult = UiSchema.TaggedEnum({
  Created: { receipt: InvitationReceiptData },
  InvalidInput: {},
  Conflict: {},
  InvitationLimitReached: {},
  ...unavailable
})

const target = { organizationId: Schema.String }

export class ReadOrganizationPeople extends Command.Service<ReadOrganizationPeople>()(
  "organization/ReadPeople",
  {
    args: {
      ...target,
      memberPage: Schema.optionalKey(OrganizationMemberPageRequestSchema)
    },
    success: PeopleResult
  }
) {}

export const CreateOrganizationInvitationArgsSchema = Schema.Struct({
  ...target,
  email: Schema.Redacted(Schema.String),
  selectedRole: Schema.optionalKey(OrganizationInvitationRoleSchema),
  selectedRoles: Schema.optionalKey(
    Schema.Array(OrganizationInvitationRoleSchema).check(
      Schema.isMinLength(1),
      Schema.isUnique()
    )
  )
}).check(
  Schema.makeFilter(
    ({ selectedRole, selectedRoles }) =>
      selectedRole === undefined ||
      selectedRoles === undefined ||
      "Specify selectedRole or selectedRoles, not both"
  )
)

export class CreateOrganizationInvitation extends Command.Service<CreateOrganizationInvitation>()(
  "organization/CreateInvitation",
  {
    args: CreateOrganizationInvitationArgsSchema,
    success: InvitationResult
  }
) {}

export type OrganizationPeopleCommands = {
  readonly read: typeof ReadOrganizationPeople.Service
  readonly invite: typeof CreateOrganizationInvitation.Service
}

export const organizationPeopleCommandsLayer = ({
  read,
  invite
}: OrganizationPeopleCommands) =>
  Layer.merge(
    ReadOrganizationPeople.toLayer(read),
    CreateOrganizationInvitation.toLayer(invite)
  )
