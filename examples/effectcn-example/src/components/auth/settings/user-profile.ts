import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { init } from "./init"
import { userProfile } from "./profile"
import { profileUpdates } from "./profile-update"
import {
  AccountSettingsEvent,
  Message,
  ModelSchema,
  classNameProp,
  formProps
} from "./shared-definition"
import {
  menuUpdates,
  ignoreUpdate,
  mutationSettled,
  readSettled,
  retriedRead
} from "./shared-update"
import { accountPending, feedback, maybeAccountSnapshot } from "./shared-view"

export type { ProfileField, ProfileOptions } from "./shared-definition"

const props = Schema.Struct({ ...classNameProp, ...formProps })
export type UserProfileProps = typeof props.Type

const UserProfileDef = Html.component({
  name: "UserProfile",
  props,
  model: ModelSchema,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})

const update = UserProfileDef.update({
  ...menuUpdates,
  ...profileUpdates,
  RetriedRead: retriedRead,
  SettledRead: readSettled,
  SettledMutation: mutationSettled,
  CancelledEmailChange: ignoreUpdate,
  PickedTheme: ignoreUpdate,
  RemovedAccount: ignoreUpdate,
  SettledEmailRequest: ignoreUpdate,
  SubmittedCode: ignoreUpdate,
  SubmittedEmail: ignoreUpdate,
  SwitchedAccount: ignoreUpdate
})

const view = UserProfileDef.view((h, model) =>
  h.div.class("flex w-full flex-col gap-4 md:gap-6").children(
    userProfile(h, {
      maybeProfile: Option.map(
        maybeAccountSnapshot(model),
        ({ profile }) => profile
      ),
      pending: accountPending(model),
      revision: model.revision,
      maybeOpen: model.maybeMenu,
      avatarPickerRevision: model.avatarPickerRevision,
      className: h.props.className
    }),
    ...feedback(h, model)
  )
)

export const UserProfile = UserProfileDef.make({ init, update, view })
