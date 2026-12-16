import { Effect, Option, Schema } from "effect"
import { deleteBinding } from "../../delete-user-plugin"
import { Command, UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import { DangerZone } from "../../security-delete-account/danger-zone"
import { Passkeys, PasskeysEnabled } from "../../security-passkeys/passkeys"
import { ActiveSessions } from "./active-sessions"
import { ChangePassword } from "./change-password"
import { securityProps } from "./configuration"
import { LinkedAccounts } from "./linked-accounts"
import { icon, navItemClass, tabListClass, settingsCopy } from "./presentation"

export type SecuritySettingsProps = typeof securityProps.Type

const resetCode = { email: Schema.Redacted(Schema.String) }
export const SecuritySettingsEvent = UiSchema.TaggedEnum({
  SignedOut: {},
  PasswordResetCodeSent: resetCode
})

export const DeleteEnabled = Command.make("DeleteEnabled", {}, () =>
  deleteBinding.pipe(Effect.map(Option.isSome))
)

const Message = UiSchema.TaggedEnum({
  ResolvedDelete: { enabled: Schema.Boolean },
  ResolvedPasskeys: { enabled: Schema.Boolean },
  PasswordChanged: {},
  SignedOut: {},
  PasswordResetCodeSent: resetCode
})

const Def = Html.component({
  name: "SecuritySettings",
  props: securityProps,
  model: Schema.Struct({
    sessionRevision: Schema.Number,
    deleteEnabled: Schema.Boolean,
    passkeys: Schema.Boolean
  }),
  message: Message,
  events: SecuritySettingsEvent,
  restore: false
})

const navigation = Def.fragment((h) =>
  h.nav
    .class("-my-1 -mr-4 min-w-0 overflow-x-auto py-1 sm:mr-0")
    .attr("aria-label", settingsCopy.settings)
    .children(
      h.div
        .class(tabListClass)
        .children(
          h.props.accountHref &&
            h.a
              .attr("href", h.props.accountHref)
              .class(navItemClass(false))
              .children(icon(h, "account"), settingsCopy.account),
          h.props.securityHref &&
            h.a
              .attrs({ href: h.props.securityHref, "aria-current": "page" })
              .class(navItemClass(true))
              .children(icon(h, "shield"), settingsCopy.security),
          h.props.organizationsHref &&
            h.a
              .attr("href", h.props.organizationsHref)
              .class(navItemClass(false))
              .children(icon(h, "organization"), "Organizations")
        )
    )
)

const update = Def.update({
  ResolvedDelete: ($, { enabled }) => $.evolve({ deleteEnabled: enabled }),
  ResolvedPasskeys: ($, { enabled }) => $.evolve({ passkeys: enabled }),
  PasswordChanged: ($) =>
    $.evolve({ sessionRevision: $.model.sessionRevision + 1 }),

  PasswordResetCodeSent: ($, { email }) =>
    $.emit(SecuritySettingsEvent.PasswordResetCodeSent({ email })),

  SignedOut: ($) => $.emit(SecuritySettingsEvent.SignedOut())
})

/** Adds plugin cards after the base cards, including when mounted as the page root. */
export function makeSecuritySettings<R = never>(
  pluginCards?: (
    h: Html.H<typeof Message.Type>
  ) => View.Input<typeof Message.Type, R>,
  Password: typeof ChangePassword = ChangePassword
) {
  const init = Def.init(($) => {
    const initial = $.set({
      sessionRevision: 0,
      passkeys: false,
      deleteEnabled: false
    })
    return pluginCards
      ? initial
      : initial
          .run(
            DeleteEnabled.make().pipe(
              Command.map((enabled) => Message.ResolvedDelete({ enabled }))
            )
          )
          .run(
            PasskeysEnabled.make().pipe(
              Command.map((enabled) => Message.ResolvedPasskeys({ enabled }))
            )
          )
  })
  const view = Def.view((h, { sessionRevision, passkeys, deleteEnabled }) => {
    const {
      emailAndPassword,
      socialProviders,
      multipleAccountsPerProvider,
      allowUnlinkingAllAccounts,
      signOutHref,
      reauthenticateHref
    } = h.props
    const { enabled, ...password } = emailAndPassword
    const reauthentication =
      reauthenticateHref === undefined ? {} : { reauthenticateHref }
    return h.div
      .class("flex w-full min-w-0 flex-col gap-4 md:gap-6", h.props.className)
      .children(
        (h.props.accountHref ||
          h.props.securityHref ||
          h.props.organizationsHref) &&
          navigation(h),
        enabled &&
          Password(h, {
            key: "password",
            props: { ...password, ...reauthentication },
            onEmit: {
              PasswordChanged: () => Message.PasswordChanged(),
              PasswordResetCodeSent: ({ email }) =>
                Message.PasswordResetCodeSent({ email })
            }
          }),
        socialProviders &&
          socialProviders.length > 0 &&
          LinkedAccounts(h, {
            key: "accounts",
            props: {
              socialProviders,
              ...reauthentication,
              ...(multipleAccountsPerProvider === undefined
                ? {}
                : { multipleAccountsPerProvider }),
              ...(allowUnlinkingAllAccounts === undefined
                ? {}
                : { allowUnlinkingAllAccounts })
            }
          }),
        ActiveSessions(h, {
          key: `sessions:${sessionRevision}`,
          props: {
            ...reauthentication,
            ...(signOutHref === undefined ? {} : { signOutHref })
          },
          onEmit: { SignedOut: () => Message.SignedOut() }
        }),
        // A root has no declaring parent, so use inline plugin content rather than a slot outlet.
        passkeys && Passkeys(h, { key: "passkeys", props: {} }),
        deleteEnabled &&
          DangerZone(h, {
            props: {},
            onEmit: {
              AccountDeleted: () => Message.SignedOut(),
              ReauthenticationRequested: () => {
                window.location.assign(reauthenticateHref ?? "/auth/sign-in")
                return undefined
              }
            }
          }),
        pluginCards?.(h)
      )
  })
  return Def.make({ init, update, view })
}

export const SecuritySettings = makeSecuritySettings()
