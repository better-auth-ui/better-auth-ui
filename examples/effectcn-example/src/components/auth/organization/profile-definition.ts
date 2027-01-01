import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BillingCodeField } from "../../../organization-route-config"
import { organizationBillingCodeValueField } from "./commands"
import {
  LogoPreparation,
  organizationLogoOptions,
  organizationLogoSettings,
  privateLogoFile
} from "./logo-upload"
import {
  ConfirmedOrganizationProfile,
  OrganizationProfileEvent,
  ProfileResult
} from "./profile-commands"

export const organizationProfileProps = {
  organizationId: Schema.String,
  className: Schema.optionalKey(Schema.String)
}
export const organizationLogoSettingsField = {
  logo: Schema.optionalKey(organizationLogoSettings)
}

export const organizationLogoOptionsField = {
  logo: Schema.optionalKey(organizationLogoOptions)
}

export const organizationProfileFieldProps = {
  hideSlug: Schema.optionalKey(Schema.Boolean),
  slugPrefix: Schema.optionalKey(Schema.String)
}
export const Draft = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  ...organizationBillingCodeValueField
})
export const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Unavailable: { signedOut: Schema.Boolean },
  Ready: {
    profile: ConfirmedOrganizationProfile,
    draft: Draft
  }
})
export const Mutation = Schema.Literals(["profile", "upload", "delete"])
export const Notice = UiSchema.TaggedEnum({
  Quiet: {},
  Saved: { operation: Mutation },
  InvalidFields: { name: Schema.Boolean, slug: Schema.Boolean },
  SlugTaken: {},
  Failed: { text: Schema.String }
})
export const Message = UiSchema.TaggedEnum({
  RetriedRead: {},
  SettledRead: { result: ProfileResult },
  EditedName: { value: Schema.String },
  EditedSlug: { value: Schema.String },
  EditedBillingCode: { value: Schema.String },
  SubmittedProfile: {},
  OpenedLogoMenu: {},
  DismissedLogoMenu: {},
  RequestedLogoPicker: {},
  SettledLogoPicker: { opened: Schema.Boolean },
  SelectedLogo: { file: privateLogoFile },
  SettledLogoPreparation: { result: LogoPreparation },
  DeletedLogo: {},
  SettledMutation: { result: ProfileResult },
  SettledLogoCleanup: { cleaned: Schema.Boolean }
})

const Model = Schema.Struct({
  phase: Phase,
  operation: Schema.NullOr(Schema.Union([Mutation, Schema.Literal("cleanup")])),
  pendingBillingCode: Schema.NullOr(
    Schema.Struct({ value: Schema.NullOr(Schema.String) })
  ),
  notice: Notice,
  logoMenuOpen: Schema.Boolean,
  pickerRevision: Schema.Number
})
export type ProfileModel = typeof Model.Type
export const Def = Html.component({
  name: "OrganizationProfileEditor",
  props: Schema.Struct({
    ...organizationProfileProps,
    ...organizationProfileFieldProps,
    mode: Schema.Literals(["profile", "logo"]),
    billingCodeField: Schema.optionalKey(BillingCodeField),
    logoEnabled: Schema.optionalKey(Schema.Boolean),
    ...organizationLogoOptionsField
  }),
  model: Model,
  message: Message,
  events: OrganizationProfileEvent,
  restore: false
})
