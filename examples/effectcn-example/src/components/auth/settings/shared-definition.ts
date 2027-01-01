import { UsernameFieldOptions } from "../username-field"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

export const ThemeValue = Schema.Literals(["system", "light", "dark"])
export type Theme = typeof ThemeValue.Type

const ProfileFieldSchema = Schema.Struct({
  name: Schema.String,
  label: Schema.String,
  type: Schema.Literals(["string", "boolean"]),
  required: Schema.optionalKey(Schema.Boolean),
  readOnly: Schema.optionalKey(Schema.Boolean),
  profile: Schema.optionalKey(Schema.Boolean)
})

export type ProfileField = typeof ProfileFieldSchema.Type

const ProfileOptionsSchema = Schema.Struct({
  avatar: Schema.optionalKey(Schema.Boolean),
  name: Schema.optionalKey(Schema.Boolean),
  username: Schema.optionalKey(Schema.Boolean),
  usernameOptions: Schema.optionalKey(UsernameFieldOptions),
  additionalFields: Schema.optionalKey(Schema.Array(ProfileFieldSchema))
})

export type ProfileOptions = typeof ProfileOptionsSchema.Type

export const classNameProp = { className: Schema.optionalKey(Schema.String) }

export const formProps = {
  profile: Schema.optionalKey(ProfileOptionsSchema)
}

const accountSection = Schema.optionalKey(
  Schema.Literals(["account", "profile", "email"])
)
export const sectionProps = { section: accountSection }

const displayImage = Schema.NullOr(Schema.String)

const additionalFields = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Boolean, Schema.Null])
)

const ProfileSchema = Schema.Struct({
  name: Schema.String,
  username: Schema.NullOr(Schema.String),
  displayUsername: Schema.optionalKey(Schema.NullOr(Schema.String)),
  email: Schema.String,
  image: displayImage,
  emailVerified: Schema.Boolean,
  additionalFields: Schema.optionalKey(additionalFields)
})

export type Profile = typeof ProfileSchema.Type

const AccountRowSchema = Schema.Struct({
  sessionId: Schema.String,
  active: Schema.Boolean,
  name: Schema.String,
  username: Schema.optionalKey(Schema.NullOr(Schema.String)),
  displayUsername: Schema.optionalKey(Schema.NullOr(Schema.String)),
  email: Schema.String,
  image: displayImage
})

export type AccountRow = typeof AccountRowSchema.Type

const SnapshotSchema = Schema.Struct({
  profile: ProfileSchema,
  sessions: Schema.Array(AccountRowSchema)
})

const privateSnapshot = Schema.Redacted(SnapshotSchema)
const privateText = Schema.Redacted(Schema.String)
const privateForm = Schema.Redacted(Schema.Record(Schema.String, Schema.String))
export const privateFile = Schema.Redacted(Schema.instanceOf(File))

export const AvatarPreparation = UiSchema.TaggedEnum({
  Prepared: { image: privateText },
  Rejected: {}
})

export const Account = UiSchema.TaggedEnum({
  Loading: {},
  Available: { snapshot: privateSnapshot },
  Unavailable: {},
  SignedOut: {}
})

export const Email = UiSchema.TaggedEnum({
  Editing: {},
  Requesting: { address: privateText },
  Verifying: { address: privateText, attempt: Schema.Number },
  Confirming: { address: privateText, attempt: Schema.Number }
})

const OperationSchema = Schema.Literals([
  "profile",
  "upload",
  "delete",
  "switch",
  "remove",
  "email"
])

export type Operation = typeof OperationSchema.Type

export const Pending = UiSchema.TaggedEnum({
  Idle: {},
  PreparingAvatar: {},
  Mutating: { operation: OperationSchema },
  Refreshing: { operation: OperationSchema }
})

export const Notice = UiSchema.TaggedEnum({
  Quiet: {},
  Failed: { text: Schema.String },
  Success: { text: Schema.String }
})

export const ModelSchema = Schema.Struct({
  maybeMenu: Schema.Option(Schema.String),
  avatarPickerRevision: Schema.Number,
  account: Account,
  email: Email,
  pending: Pending,
  notice: Notice,
  revision: Schema.Number
})

export type Model = typeof ModelSchema.Type

export const AvatarInput = Html.ref("AccountAvatarInput", "input")

export const Message = UiSchema.TaggedEnum({
  OpenedMenu: { id: Schema.String },
  ClosedMenu: { id: Schema.String },
  RequestedAvatarPicker: {},
  SettledAvatarPicker: { opened: Schema.Boolean },
  PickedTheme: { theme: ThemeValue },
  RetriedRead: {},
  SettledRead: { account: Account },
  SubmittedProfile: { fields: privateForm },
  SelectedAvatar: { file: privateFile },
  SettledAvatar: { result: AvatarPreparation },
  DeletedAvatar: {},
  SubmittedEmail: { address: privateText },
  CancelledEmailChange: {},
  SettledEmailRequest: { confirmed: Schema.Boolean },
  SubmittedCode: { code: privateText },
  SwitchedAccount: { sessionId: Schema.String },
  RemovedAccount: { sessionId: Schema.String },
  SettledMutation: { confirmed: Schema.Boolean }
})

export const AccountSettingsEvent = UiSchema.TaggedEnum({
  ThemeChanged: { theme: ThemeValue },
  AccountChanged: {},
  SignedOut: {}
})

export const AccountFormDef = Html.component({
  name: "AccountForm",
  props: Schema.Struct({ ...formProps, ...sectionProps, ...classNameProp }),
  model: ModelSchema,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})

export const visibleSection = (
  props: typeof AccountFormDef.props.Type,
  section: "profile" | "email"
) =>
  props.section === section ||
  props.section === undefined ||
  props.section === "account"
