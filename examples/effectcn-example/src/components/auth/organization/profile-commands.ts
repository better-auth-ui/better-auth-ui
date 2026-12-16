import { Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { organizationBillingCodeValueField } from "./commands"

export const OrganizationProfileSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  slug: Schema.String,
  logo: Schema.NullOr(Schema.String),
  canUpdate: Schema.Boolean,
  ...organizationBillingCodeValueField
})
export type OrganizationProfileData = typeof OrganizationProfileSchema.Type

export const ConfirmedOrganizationProfile = Schema.Redacted(
  OrganizationProfileSchema
)
export const ProfileResult = UiSchema.TaggedEnum({
  Confirmed: { profile: ConfirmedOrganizationProfile },
  Unavailable: {},
  SignedOut: {},
  Forbidden: {},
  InvalidInput: {},
  SlugTaken: {}
})

export const OrganizationProfileEvent = UiSchema.TaggedEnum({
  ProfileChanged: { profile: ConfirmedOrganizationProfile }
})

const targetArgs = { organizationId: Schema.String }

export class ReadOrganizationProfile extends Command.Service<ReadOrganizationProfile>()(
  "organization/ReadProfile",
  { args: targetArgs, success: ProfileResult }
) {}

export class UpdateOrganizationProfile extends Command.Service<UpdateOrganizationProfile>()(
  "organization/UpdateProfile",
  {
    args: {
      ...targetArgs,
      name: Schema.String,
      slug: Schema.optionalKey(Schema.String),
      ...organizationBillingCodeValueField
    },
    success: ProfileResult
  }
) {}

export class SetOrganizationLogo extends Command.Service<SetOrganizationLogo>()(
  "organization/SetLogo",
  {
    args: {
      ...targetArgs,
      logo: Schema.NullOr(Schema.Redacted(Schema.String))
    },
    success: ProfileResult
  }
) {}

export type OrganizationProfileCommands = {
  readonly read: typeof ReadOrganizationProfile.Service
  readonly update: typeof UpdateOrganizationProfile.Service
  readonly setLogo: typeof SetOrganizationLogo.Service
}

export const organizationProfileCommandsLayer = ({
  read,
  update,
  setLogo
}: OrganizationProfileCommands) =>
  Layer.mergeAll(
    ReadOrganizationProfile.toLayer(read),
    UpdateOrganizationProfile.toLayer(update),
    SetOrganizationLogo.toLayer(setLogo)
  )
