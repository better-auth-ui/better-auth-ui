import {
  type ConfirmAccountEmailChange,
  type ReadAccountSettings,
  RemoveAccountSession,
  type RequestAccountEmailChange,
  SwitchAccountSession,
  type UpdateAccountProfile
} from "@better-auth-ui/effect-ui"
import { Array, Option, Redacted } from "effect"
import { Command, type Component } from "effect/ui"
import {
  Account,
  AccountSettingsDef,
  AccountSettingsEvent,
  type Message,
  Notice,
  Pending,
  type AccountSettingsProps,
  type Model
} from "./definition"
import { emailUpdates } from "./email-update"
import { profileUpdates } from "./profile-update"
import {
  canMutate,
  ignoreUpdate,
  menuUpdates,
  mutationSettled,
  readSettled,
  retriedRead,
  settledMutation
} from "./shared-update"

const deviceAction = AccountSettingsDef.update(
  "SwitchedAccount",
  ($, { sessionId }) => {
    const { account } = $.model
    if (
      !Account.is("Available")(account) ||
      !canMutate($.model) ||
      !Array.some(
        Redacted.value(account.snapshot).sessions,
        (row) => row.sessionId === sessionId && !row.active
      )
    ) {
      return $.model
    }

    return $.evolve({
      pending: Pending.Mutating({ operation: "switch" }),
      maybeMenu: Option.none(),
      notice: Notice.Quiet()
    }).run(
      SwitchAccountSession.make({ sessionId }).pipe(
        Command.map((result) => settledMutation(result))
      )
    )
  }
)

type SettingsMessage = typeof Message.Type

type SettingsEvent = typeof AccountSettingsEvent.Type

type SettingsCommands =
  | ReadAccountSettings
  | UpdateAccountProfile
  | RequestAccountEmailChange
  | ConfirmAccountEmailChange
  | SwitchAccountSession
  | RemoveAccountSession

type SettingsUpdate<Commands = SettingsCommands> = (
  context: Component.Update<
    Model,
    SettingsMessage,
    SettingsEvent,
    AccountSettingsProps
  >,
  message: SettingsMessage
) => Model | Component.Step<Model, SettingsMessage, SettingsEvent, Commands>

const sessionUpdates = {
  ...menuUpdates,

  RetriedRead: retriedRead,

  SettledRead: readSettled,

  SwitchedAccount: deviceAction,

  RemovedAccount: AccountSettingsDef.update(
    "RemovedAccount",
    ($, { sessionId }) => {
      const { account } = $.model
      if (
        !Account.is("Available")(account) ||
        !canMutate($.model) ||
        !Array.some(
          Redacted.value(account.snapshot).sessions,
          (row) => row.sessionId === sessionId
        )
      ) {
        return $.model
      }

      return $.evolve({
        pending: Pending.Mutating({ operation: "remove" }),
        maybeMenu: Option.none(),
        notice: Notice.Quiet()
      }).run(
        RemoveAccountSession.make({ sessionId }).pipe(
          Command.map((result) => settledMutation(result))
        )
      )
    }
  ),

  SettledMutation: mutationSettled
}

export const sessionUpdate: SettingsUpdate<
  ReadAccountSettings | SwitchAccountSession | RemoveAccountSession
> = AccountSettingsDef.update({
  ...sessionUpdates,
  PickedTheme: ignoreUpdate,
  RequestedAvatarPicker: ignoreUpdate,
  SettledAvatarPicker: ignoreUpdate,
  SubmittedProfile: ignoreUpdate,
  SelectedAvatar: ignoreUpdate,
  SettledAvatar: ignoreUpdate,
  DeletedAvatar: ignoreUpdate,
  SubmittedEmail: ignoreUpdate,
  CancelledEmailChange: ignoreUpdate,
  SettledEmailRequest: ignoreUpdate,
  SubmittedCode: ignoreUpdate
})

export const update: SettingsUpdate = AccountSettingsDef.update({
  ...sessionUpdates,
  ...profileUpdates,
  ...emailUpdates,

  PickedTheme: ($, { theme }) =>
    $.emit(AccountSettingsEvent.ThemeChanged({ theme }))
})
