import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { changeEmail } from "./change-email"
import { emailUpdates } from "./email-update"
import { init } from "./init"
import {
  AccountSettingsEvent,
  Message,
  ModelSchema,
  classNameProp
} from "./shared-definition"
import {
  ignoreUpdate,
  mutationSettled,
  readSettled,
  retriedRead
} from "./shared-update"
import { accountPending, feedback, maybeAccountSnapshot } from "./shared-view"

const props = Schema.Struct(classNameProp)
export type ChangeEmailProps = typeof props.Type

const ChangeEmailDef = Html.component({
  name: "ChangeEmail",
  props,
  model: ModelSchema,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})

const update = ChangeEmailDef.update({
  ...emailUpdates,
  RetriedRead: retriedRead,
  SettledRead: readSettled,
  SettledMutation: mutationSettled,
  ClosedMenu: ignoreUpdate,
  DeletedAvatar: ignoreUpdate,
  OpenedMenu: ignoreUpdate,
  PickedTheme: ignoreUpdate,
  RemovedAccount: ignoreUpdate,
  RequestedAvatarPicker: ignoreUpdate,
  SelectedAvatar: ignoreUpdate,
  SettledAvatar: ignoreUpdate,
  SettledAvatarPicker: ignoreUpdate,
  SubmittedProfile: ignoreUpdate,
  SwitchedAccount: ignoreUpdate
})

const view = ChangeEmailDef.view((h, model) =>
  h.div.class("flex w-full flex-col gap-4 md:gap-6").children(
    changeEmail(h, {
      email: model.email,
      maybeAddress: Option.map(
        maybeAccountSnapshot(model),
        ({ profile }) => profile.email
      ),
      pending: accountPending(model),
      revision: model.revision,
      className: h.props.className
    }),
    ...feedback(h, model)
  )
)

export const ChangeEmail = ChangeEmailDef.make({ init, update, view })
