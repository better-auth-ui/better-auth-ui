import { UpdateAccountProfile } from "@better-auth-ui/effect-ui"
import { Array, Option, Redacted } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { avatarMimeTypes, PrepareAccountAvatar } from "./avatar-command"
import { configuredFields } from "./profile"
import {
  Account,
  AccountFormDef,
  AvatarInput,
  AvatarPreparation,
  Message,
  Notice,
  Pending,
  visibleSection
} from "./shared-definition"
import {
  canMutate,
  details,
  settledMutation,
  type FormHandlers
} from "./shared-update"

const profileSubmission = AccountFormDef.update(
  "SubmittedProfile",
  ($, { fields }) => {
    if (!canMutate($.model) || !visibleSection($.props, "profile")) {
      return $.model
    }

    const form = Redacted.value(fields)
    const config = $.props.profile
    const name =
      config?.name !== false ? (form["name"] ?? "").trim() : undefined
    const username =
      config?.username !== false ? (form["username"] ?? "").trim() : undefined
    if (name === "") {
      return $.evolve({ notice: Notice.Failed({ text: "Enter a name." }) })
    }
    const options = config?.usernameOptions
    const min = options?.minUsernameLength ?? 3
    const max = options?.maxUsernameLength ?? 30
    if (
      username !== undefined &&
      (username.length < min ||
        username.length > max ||
        !/^[A-Za-z0-9._]+$/u.test(username))
    ) {
      return $.evolve({
        notice: Notice.Failed({
          text: `Enter a username with ${min}–${max} letters, numbers, dots, or underscores.`
        })
      })
    }

    const fieldsToSave = Array.filter(
      configuredFields(config),
      (field) => !field.readOnly
    )
    const entries = Array.map(fieldsToSave, (field) => ({
      field,
      value:
        field.type === "boolean"
          ? form[field.name] === "on"
          : form[field.name]?.trim() || null
    }))
    if (
      Array.some(
        entries,
        ({ field, value }) =>
          field.required === true && (value === null || value === false)
      )
    ) {
      return $.evolve({
        notice: Notice.Failed({ text: "Complete all required profile fields." })
      })
    }
    if (
      name === undefined &&
      username === undefined &&
      Array.isReadonlyArrayEmpty(entries)
    ) {
      return $.model
    }

    const patch = {
      ...(name === undefined ? {} : { name }),
      ...(username === undefined ? {} : { username }),
      ...(username !== undefined &&
        options?.displayUsername &&
        form["displayUsername"] !== undefined && {
          displayUsername: form["displayUsername"]
        }),
      ...(Array.isReadonlyArrayNonEmpty(entries)
        ? {
            additionalFields: Object.fromEntries(
              Array.map(entries, ({ field, value }) => [field.name, value])
            )
          }
        : {})
    }
    return $.evolve({
      pending: Pending.Mutating({ operation: "profile" }),
      notice: Notice.Quiet()
    }).run(
      UpdateAccountProfile.make(patch).pipe(
        Command.map((result) => settledMutation(result))
      )
    )
  }
)

export const profileUpdates: FormHandlers<
  | "SubmittedProfile"
  | "RequestedAvatarPicker"
  | "SettledAvatarPicker"
  | "SelectedAvatar"
  | "SettledAvatar"
  | "DeletedAvatar",
  UpdateAccountProfile
> = {
  SubmittedProfile: profileSubmission,

  RequestedAvatarPicker: AccountFormDef.update("RequestedAvatarPicker", ($) => {
    if (
      !canMutate($.model) ||
      !visibleSection($.props, "profile") ||
      $.props.profile?.avatar === false
    ) {
      return $.model
    }
    return $.evolve({ maybeMenu: Option.none(), notice: Notice.Quiet() }).run(
      HtmlCommand.showPicker(AvatarInput, ({ opened }) =>
        Message.SettledAvatarPicker({ opened })
      )
    )
  }),

  SettledAvatarPicker: AccountFormDef.update(
    "SettledAvatarPicker",
    ($, { opened }) =>
      opened
        ? $.model
        : $.evolve({
            notice: Notice.Failed({ text: "Could not open the file picker." })
          })
  ),

  SelectedAvatar: AccountFormDef.update("SelectedAvatar", ($, { file }) => {
    if (
      !canMutate($.model) ||
      !visibleSection($.props, "profile") ||
      $.props.profile?.avatar === false
    ) {
      return $.model
    }

    const source = Redacted.value(file)
    const avatarPickerRevision = $.model.avatarPickerRevision + 1
    if (
      !avatarMimeTypes.includes(source.type) ||
      source.size === 0 ||
      source.size > 5 * 1024 * 1024
    ) {
      return $.evolve({
        notice: Notice.Failed({
          text: "Choose a PNG, JPEG, or WebP image up to 5 MB."
        }),
        avatarPickerRevision
      })
    }

    return $.evolve({
      pending: Pending.PreparingAvatar(),
      notice: Notice.Quiet(),
      avatarPickerRevision
    }).run(
      PrepareAccountAvatar.make({ file }).pipe(
        Command.map((result) => Message.SettledAvatar({ result }))
      )
    )
  }),

  SettledAvatar: AccountFormDef.update("SettledAvatar", ($, { result }) => {
    if (!Pending.is("PreparingAvatar")($.model.pending)) {
      return $.model
    }

    return AvatarPreparation.is("Prepared")(result)
      ? $.evolve({ pending: Pending.Mutating({ operation: "upload" }) }).run(
          UpdateAccountProfile.make({
            image: Redacted.value(result.image)
          }).pipe(Command.map((outcome) => settledMutation(outcome)))
        )
      : $.evolve({
          pending: Pending.Idle(),
          notice: Notice.Failed({ text: details.upload.failed })
        })
  }),

  DeletedAvatar: AccountFormDef.update("DeletedAvatar", ($) => {
    const { account } = $.model
    if (
      !Account.is("Available")(account) ||
      !canMutate($.model) ||
      !visibleSection($.props, "profile") ||
      $.props.profile?.avatar === false ||
      !Redacted.value(account.snapshot).profile.image
    ) {
      return $.model
    }

    return $.evolve({
      pending: Pending.Mutating({ operation: "delete" }),
      maybeMenu: Option.none(),
      notice: Notice.Quiet()
    }).run(
      UpdateAccountProfile.make({ image: null }).pipe(
        Command.map((result) => settledMutation(result))
      )
    )
  })
}
