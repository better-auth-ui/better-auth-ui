import { ThemePresentation } from "@better-auth-ui/effect-ui"
import { Schema } from "effect"
import { Html } from "effect/ui/html"
import {
  AccountSettingsEvent,
  Message,
  ModelSchema,
  ThemeValue,
  classNameProp,
  formProps,
  sectionProps
} from "./shared-definition"

export {
  Account,
  AccountSettingsEvent,
  AvatarInput,
  AvatarPreparation,
  Email,
  Message,
  Notice,
  Pending,
  type AccountRow,
  type Model,
  type Operation,
  type Profile,
  type ProfileField,
  type ProfileOptions,
  type Theme,
  privateFile,
  visibleSection
} from "./shared-definition"

export const MultiSessionLabels = Schema.Struct({
  manageAccounts: Schema.String,
  switchAccount: Schema.String,
  addAccount: Schema.String,
  manageAccountsDescription: Schema.String
})

export const accountCompositionProps = {
  multiSession: Schema.optionalKey(MultiSessionLabels),
  showAppearance: Schema.optionalKey(Schema.Boolean),
  showManageAccounts: Schema.optionalKey(Schema.Boolean)
}

const AccountSettingsPropsSchema = Schema.Struct({
  theme: ThemeValue,
  themePresentation: Schema.optionalKey(ThemePresentation),
  // Older hosts may still pass this prop; verification is a separate auth flow.
  verifyEmailHref: Schema.optionalKey(Schema.String),
  accountHref: Schema.optionalKey(Schema.String),
  securityHref: Schema.optionalKey(Schema.String),
  organizationsHref: Schema.optionalKey(Schema.String),
  ...sectionProps,
  ...classNameProp,
  ...accountCompositionProps,
  ...formProps
})

export type AccountSettingsProps = typeof AccountSettingsPropsSchema.Type

export const AccountSettingsDef = Html.component({
  name: "AccountSettings",
  props: AccountSettingsPropsSchema,
  model: ModelSchema,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})
