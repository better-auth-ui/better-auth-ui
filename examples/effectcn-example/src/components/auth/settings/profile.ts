import { usernameFields } from "../username-field"
import { localization } from "@better-auth-ui/core"
import { Array, Option, Redacted } from "effect"
import { Button } from "effect/ui/kit"
import { card, cardContent, cardFooter } from "../../ui/card"
import { renderUserAvatar } from "../../user/user-avatar"
import { actionMenu } from "./action-menu"
import { accountButtonClass, accountInputClass } from "./styles"
import { avatarMimeTypes } from "./avatar-command"
import {
  AccountFormDef,
  AvatarInput,
  Message,
  type Profile,
  type ProfileOptions
} from "./shared-definition"

const reserved = new Set([
  ...Object.getOwnPropertyNames(Object.prototype),
  "prototype",
  "id",
  "name",
  "username",
  "displayusername",
  "email",
  "emailverified",
  "image",
  "password",
  "token",
  "sessionid",
  "userid",
  "role",
  "roles",
  "permission",
  "permissions",
  "isadmin",
  "banned",
  "banreason",
  "banexpires",
  "createdat",
  "updatedat",
  "additionalfields",
  "fetchoptions"
])

export function configuredFields(options: ProfileOptions | undefined) {
  const fields = options?.additionalFields ?? []
  const counts = Array.reduce(
    fields,
    new Map<string, number>(),
    (byName, { name }) => {
      const key = name.toLowerCase()
      return byName.set(key, (byName.get(key) ?? 0) + 1)
    }
  )
  return Array.filter(fields, ({ name, profile }) => {
    const key = name.toLowerCase()
    return (
      profile !== false &&
      /^[A-Za-z][A-Za-z0-9_]*$/u.test(name) &&
      !reserved.has(key) &&
      counts.get(key) === 1
    )
  })
}

const profileLabelClass = "grid gap-2 text-sm leading-snug font-medium"

const profileText = AccountFormDef.fragment(
  (
    h,
    options: {
      readonly name: string
      readonly label: string
      readonly value: string
      readonly disabled: boolean
      readonly readOnly?: boolean
      readonly required?: boolean
      readonly autocomplete?: string
    }
  ) =>
    h.label
      .key(options.name)
      .class(profileLabelClass)
      .children(
        options.label,
        h.input
          .attrs({
            "data-slot": "input",
            type: "text",
            name: options.name,
            value: options.value,
            autocomplete: options.autocomplete,
            disabled: options.disabled ? "" : undefined,
            readonly: options.readOnly ? "" : undefined,
            required: options.required ? "" : undefined
          })
          .class(accountInputClass)
      )
)

const avatarControls = AccountFormDef.fragment(
  (
    h,
    {
      profile,
      pending,
      maybeOpen,
      avatarPickerRevision
    }: {
      readonly profile: Profile
      readonly pending: boolean
      readonly maybeOpen: Option.Option<string>
      readonly avatarPickerRevision: number
    }
  ) =>
    h.div.class("grid gap-2").children(
      h.p
        .class("text-sm leading-snug font-medium")
        .children(localization.settings.avatar),
      h.input
        .key(`avatar-${avatarPickerRevision}`)
        .ref(AvatarInput)
        .attrs({
          type: "file",
          "aria-label": "Avatar file",
          tabindex: "-1",
          accept: avatarMimeTypes.join(","),
          disabled: pending ? "" : undefined
        })
        .class("sr-only")
        .on("change", ({ files }) =>
          Option.match(Array.head(files), {
            onSome: (file) =>
              Message.SelectedAvatar({ file: Redacted.make(file) }),
            onNone: () => undefined
          })
        ),
      h.div.class("flex items-center gap-4").children(
        Button(h, {
          props: { type: "button", disabled: pending },
          onPress: Message.RequestedAvatarPicker()
        })
          .attr("aria-label", localization.settings.uploadAvatar)
          .class(accountButtonClass("ghost", "avatar"))
          .children(
            renderUserAvatar(h, {
              user: profile,
              className:
                "size-12 overflow-visible *:flex *:size-full *:items-center *:justify-center *:rounded-full *:bg-muted after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten"
            })
          ),
        actionMenu(h, {
          id: "avatar",
          label: localization.settings.changeAvatar,
          triggerText: localization.settings.changeAvatar,
          variant: "secondary",
          pending,
          maybeOpen,
          actions: [
            {
              value: "upload",
              label: localization.settings.uploadAvatar,
              message: Message.RequestedAvatarPicker()
            },
            {
              value: "delete",
              label: localization.settings.deleteAvatar,
              disabled: !profile.image,
              message: Message.DeletedAvatar()
            }
          ]
        })
      )
    )
)

const profileControls = AccountFormDef.fragment(
  (
    h,
    {
      profile,
      pending,
      maybeOpen,
      avatarPickerRevision
    }: {
      profile: Profile
      pending: boolean
      maybeOpen: Option.Option<string>
      avatarPickerRevision: number
    }
  ) => {
    const config = h.props.profile
    return [
      config?.avatar !== false &&
        avatarControls(h, {
          profile,
          pending,
          maybeOpen,
          avatarPickerRevision
        }),
      config?.name !== false &&
        profileText(h, {
          name: "name",
          label: "Name",
          value: profile.name,
          disabled: pending,
          required: true,
          autocomplete: "name"
        }),
      config?.username !== false &&
        (config?.usernameOptions
          ? usernameFields(h, config.usernameOptions, {
              disabled: pending,
              username: profile.username,
              displayUsername: profile.displayUsername ?? null,
              inputClass: accountInputClass,
              labelClass: profileLabelClass
            })
          : profileText(h, {
              name: "username",
              label: "Username",
              value: profile.username ?? "",
              disabled: pending,
              required: true,
              autocomplete: "username"
            })),
      ...Array.map(configuredFields(config), (field) => {
        const value = profile.additionalFields?.[field.name]
        return field.type === "boolean"
          ? h.label
              .key(field.name)
              .class("flex items-center gap-2 text-sm leading-snug font-medium")
              .children(
                h.input
                  .attrs({
                    type: "checkbox",
                    name: field.name,
                    value: "on",
                    checked: value === true ? "" : undefined,
                    disabled: pending || field.readOnly ? "" : undefined,
                    required: field.required && !field.readOnly ? "" : undefined
                  })
                  .class("size-4 accent-primary"),
                field.label
              )
          : profileText(h, {
              ...field,
              value: typeof value === "string" ? value : "",
              disabled: pending
            })
      })
    ]
  }
)

export const userProfile = AccountFormDef.fragment(
  (
    h,
    {
      maybeProfile,
      pending,
      revision,
      className,
      maybeOpen,
      avatarPickerRevision
    }: {
      readonly maybeProfile: Option.Option<Profile>
      readonly pending: boolean
      readonly revision: number
      readonly className?: string | undefined
      readonly maybeOpen: Option.Option<string>
      readonly avatarPickerRevision: number
    }
  ) => {
    const config = h.props.profile ?? {}
    const canEdit =
      config.name !== false ||
      config.username !== false ||
      Array.some(configuredFields(config), (field) => !field.readOnly)
    const canChangeAvatar = config.avatar !== false
    const showsAdditionalFields = Array.isReadonlyArrayNonEmpty(
      configuredFields(config)
    )
    return (
      (canEdit || canChangeAvatar || showsAdditionalFields) &&
      h.div.children(
        h.h2
          .class("mb-3 text-sm font-semibold")
          .children(localization.settings.userProfile),
        h.form
          .key(`profile-${revision}`)
          .attrs({
            "aria-label": localization.settings.userProfile,
            "aria-busy": pending ? "true" : "false",
            method: "post"
          })
          .on(
            "submit",
            ({ fields }) =>
              Message.SubmittedProfile({ fields: Redacted.make(fields) }),
            { preventDefault: "always" }
          )
          .children(
            card(h, {
              ...(className === undefined ? {} : { className })
            }).children(
              cardContent(h)
                .class("grid gap-6")
                .children(
                  Option.match(maybeProfile, {
                    onNone: () =>
                      pending &&
                      h.div
                        .attr("aria-hidden", "true")
                        .class("grid gap-3")
                        .children(
                          canChangeAvatar &&
                            h.span.class(
                              "size-12 animate-pulse rounded-full bg-muted"
                            ),
                          canEdit &&
                            h.span.class(
                              "h-8 w-full animate-pulse rounded-md bg-muted"
                            )
                        ),
                    onSome: (profile) =>
                      profileControls(h, {
                        profile,
                        pending,
                        maybeOpen,
                        avatarPickerRevision
                      })
                  })
                ),
              canEdit &&
                cardFooter(h).children(
                  Button(h, {
                    props: {
                      type: "submit",
                      disabled: pending || Option.isNone(maybeProfile)
                    }
                  })
                    .class(accountButtonClass())
                    .children(localization.settings.saveChanges)
                )
            )
          )
      )
    )
  }
)
