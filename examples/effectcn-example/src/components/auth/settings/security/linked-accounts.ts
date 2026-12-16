import { getProviderName } from "@better-auth-ui/core"
import { Array, Match, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Dialog, DialogEvents } from "effect/ui/kit"
import { Button } from "#ui/button"
import { card, cardContent } from "../../../ui/card"
import {
  LinkSecurityAccount,
  ReadSecurityAccounts,
  SecurityAccount,
  SecurityAccountsResult,
  SecurityLinkResult,
  SecurityMutationResult,
  UnlinkSecurityAccount
} from "./commands"
import { linkedAccountsProps } from "./configuration"
import {
  dialogBackdropClass,
  dialogClass,
  dialogViewportClass,
  feedback,
  heading,
  icon,
  providerIcon,
  reauthenticate,
  retry,
  rowClass,
  rowTitleClass,
  rowDescriptionClass,
  outlineAction,
  itemMediaClass,
  rowSkeleton,
  settingsCopy
} from "./presentation"

export type LinkedAccountsProps = typeof linkedAccountsProps.Type

const IdentityList = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { accounts: Schema.Array(SecurityAccount) },
  Unavailable: {},
  ReauthenticationRequired: {}
})

const Operation = UiSchema.TaggedEnum({
  Ready: {},
  Linking: { providerId: Schema.String },
  Redirecting: { providerId: Schema.String },
  Unlinking: { id: Schema.String },
  Reauthentication: { id: Schema.NullOr(Schema.String) }
})

const Message = UiSchema.TaggedEnum({
  SettledRead: { identities: IdentityList },
  RetriedRead: {},
  RequestedLink: { providerId: Schema.String },
  RequestedUnlink: { id: Schema.String },
  SettledLink: { outcome: SecurityLinkResult },
  SettledUnlink: { outcome: SecurityMutationResult },
  DismissedReauthentication: {}
})

const Def = Html.component({
  name: "LinkedAccounts",
  props: linkedAccountsProps,
  model: Schema.Struct({
    identities: IdentityList,
    operation: Operation,
    error: Schema.String,
    status: Schema.String
  }),
  message: Message,
  restore: false
})

const read = () =>
  ReadSecurityAccounts.make().pipe(
    Command.map((result) =>
      Message.SettledRead({
        identities: SecurityAccountsResult.is("Loaded")(result)
          ? IdentityList.Loaded({ accounts: result.accounts })
          : result
      })
    )
  )

const canUnlink = (
  props: LinkedAccountsProps,
  accounts: readonly (typeof SecurityAccount.Type)[]
) => props.allowUnlinkingAllAccounts === true || accounts.length > 1

const canLink = (
  props: LinkedAccountsProps,
  accounts: readonly (typeof SecurityAccount.Type)[],
  providerId: string
) =>
  providerId !== "credential" &&
  Array.some(
    props.socialProviders ?? [],
    (provider) => provider.id === providerId
  ) &&
  (props.multipleAccountsPerProvider !== false ||
    !Array.some(accounts, (account) => account.providerId === providerId))

const providerName = (props: LinkedAccountsProps, id: string) =>
  (props.socialProviders ?? []).find((provider) => provider.id === id)?.name ??
  getProviderName(id)

const linkedRow = Def.fragment(
  (
    h,
    account: typeof SecurityAccount.Type,
    canRemove: boolean,
    operation: typeof Operation.Type
  ) => {
    const name = providerName(h.props, account.providerId)
    const label = settingsCopy.unlinkProvider.replace("{{provider}}", name)
    return h.li
      .key(`account:${account.id}`)
      .class(rowClass)
      .children(
        h.div
          .class(
            itemMediaClass,
            account.displayName && "translate-y-0.5 self-start"
          )
          .children(providerIcon(h, account.providerId)),
        h.div
          .class("flex flex-1 flex-col gap-1")
          .children(
            h.p.class(rowTitleClass).children(name),
            account.displayName &&
              h.p.class(rowDescriptionClass).children(account.displayName)
          ),
        Button(h, {
          variant: "outline",
          size: "sm",
          class: outlineAction,
          props: {
            type: "button",
            disabled: !canRemove || !Operation.is("Ready")(operation)
          },
          loading:
            Operation.is("Unlinking")(operation) && operation.id === account.id,
          onPress: Message.RequestedUnlink({ id: account.id })
        })
          .attrs({
            id: h.id("unlink", account.id),
            "aria-label": label,
            title: canRemove
              ? undefined
              : settingsCopy.lastAccountUnlinkingDisabled
          })
          .children(
            icon(h, "unlink"),
            settingsCopy.unlinkProvider.replace("{{provider}}", "").trim()
          )
      )
  }
)

const availableRow = Def.fragment(
  (h, id: string, operation: typeof Operation.Type) => {
    const name = providerName(h.props, id)
    const label = settingsCopy.linkProvider.replace("{{provider}}", name)
    const loading =
      (Operation.is("Linking")(operation) ||
        Operation.is("Redirecting")(operation)) &&
      operation.providerId === id
    return h.li
      .key(`provider:${id}`)
      .class(rowClass)
      .children(
        h.div
          .class(itemMediaClass, "translate-y-0.5 self-start opacity-50")
          .children(providerIcon(h, id)),
        h.div
          .class("flex flex-1 flex-col gap-1")
          .children(
            h.p.class(rowTitleClass).children(name),
            h.p.class(rowDescriptionClass).children(label)
          ),
        Button(h, {
          variant: "outline",
          size: "sm",
          class: outlineAction,
          props: {
            type: "button",
            disabled: !Operation.is("Ready")(operation)
          },
          loading,
          onPress: Message.RequestedLink({ providerId: id })
        })
          .attr("aria-label", label)
          .children(icon(h, "link"), settingsCopy.link)
      )
  }
)

const reauthenticationDialog = Def.fragment(
  (h, operation: typeof Operation.Type) =>
    Dialog(h, {
      props: {
        open: Operation.is("Reauthentication")(operation),
        triggerId:
          Operation.is("Reauthentication")(operation) && operation.id !== null
            ? h.id("unlink", operation.id)
            : undefined
      },
      onEmit: (event) =>
        DialogEvents.is("RequestedClose")(event)
          ? Message.DismissedReauthentication()
          : undefined,
      view: (dialog) =>
        h.div.children(
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class(dialogBackdropClass)),
            dialog.viewport(h.div.class(dialogViewportClass)).children(
              dialog.popup(h.div.class(dialogClass)).children(
                dialog
                  .title(h.h3.class("sr-only"))
                  .children(settingsCopy.reauthenticationTitle),
                reauthenticate(h, h.props.reauthenticateHref, false),
                Button(h, {
                  size: "sm",
                  variant: "outline",
                  props: { type: "button" },
                  onPress: Message.DismissedReauthentication()
                }).children(settingsCopy.cancel)
              )
            )
          )
        )
    })
)

const content = Def.fragment(
  (h, identities: typeof IdentityList.Type, operation: typeof Operation.Type) =>
    IdentityList.match(identities, {
      Loading: () =>
        h.div
          .attr("aria-busy", "true")
          .children(
            ...Array.map(h.props.socialProviders ?? [], ({ id }) =>
              rowSkeleton(h, id)
            )
          ),
      Unavailable: () =>
        h.div
          .class("grid justify-items-start gap-2 p-4")
          .children(
            feedback(h, "alert", "Could not load linked accounts."),
            retry(h, Message.RetriedRead())
          ),
      ReauthenticationRequired: () =>
        h.div
          .class("p-4")
          .children(reauthenticate(h, h.props.reauthenticateHref)),
      Loaded: ({ accounts }) => {
        const canRemove = canUnlink(h.props, accounts)
        return h.ul.class("m-0 flex list-none flex-col divide-y p-0").children(
          ...Array.map(
            Array.filter(
              accounts,
              (account) => account.providerId !== "credential"
            ),
            (account) => linkedRow(h, account, canRemove, operation)
          ),
          ...Array.map(
            Array.filter(h.props.socialProviders ?? [], ({ id }) =>
              canLink(h.props, accounts, id)
            ),
            ({ id }) => availableRow(h, id, operation)
          )
        )
      }
    })
)

const init = Def.init(($) =>
  $.set({
    identities: IdentityList.Loading(),
    operation: Operation.Ready(),
    error: "",
    status: ""
  }).run(read())
)

const update = Def.update({
  SettledRead: ($, { identities }) => $.evolve({ identities }),

  RetriedRead: ($) =>
    IdentityList.is("Unavailable")($.model.identities)
      ? $.evolve({
          identities: IdentityList.Loading(),
          error: "",
          status: ""
        }).run(read())
      : $.model,

  RequestedLink: ($, { providerId }) => {
    const { identities, operation } = $.model
    if (
      !IdentityList.is("Loaded")(identities) ||
      !Operation.is("Ready")(operation) ||
      !canLink($.props, identities.accounts, providerId)
    )
      return $.model
    return $.evolve({
      operation: Operation.Linking({ providerId }),
      error: "",
      status: ""
    }).run(
      LinkSecurityAccount.make({ providerId }).pipe(
        Command.map((outcome) => Message.SettledLink({ outcome }))
      )
    )
  },

  RequestedUnlink: ($, { id }) => {
    const { identities, operation } = $.model
    if (
      !IdentityList.is("Loaded")(identities) ||
      !Operation.is("Ready")(operation) ||
      !canUnlink($.props, identities.accounts) ||
      !Array.some(
        identities.accounts,
        (account) => account.id === id && account.providerId !== "credential"
      )
    )
      return $.model
    return $.evolve({
      operation: Operation.Unlinking({ id }),
      error: "",
      status: ""
    }).run(
      UnlinkSecurityAccount.make({ id }).pipe(
        Command.map((outcome) => Message.SettledUnlink({ outcome }))
      )
    )
  },

  SettledLink: ($, { outcome }) => {
    const { operation } = $.model
    if (!Operation.is("Linking")(operation)) return $.model
    return Match.value(outcome).pipe(
      Match.when("redirecting", () =>
        $.evolve({
          operation: Operation.Redirecting({
            providerId: operation.providerId
          })
        })
      ),

      Match.when("reauthentication-required", () =>
        $.evolve({ operation: Operation.Reauthentication({ id: null }) })
      ),

      Match.when("unavailable", () =>
        $.evolve({
          operation: Operation.Ready(),
          error: "This provider is not available for linking."
        })
      ),

      Match.when("unconfirmed", () =>
        $.evolve({
          operation: Operation.Ready(),
          error: "Could not link the account. Try again."
        })
      ),
      Match.exhaustive
    )
  },

  SettledUnlink: ($, { outcome }) => {
    const { operation } = $.model
    if (!Operation.is("Unlinking")(operation)) return $.model
    return Match.value(outcome).pipe(
      Match.when("confirmed", () =>
        $.evolve({
          identities: IdentityList.Loading(),
          operation: Operation.Ready(),
          status: settingsCopy.accountUnlinked
        }).run(read())
      ),

      Match.when("reauthentication-required", () =>
        $.evolve({
          operation: Operation.Reauthentication({ id: operation.id })
        })
      ),

      Match.when("unconfirmed", () =>
        $.evolve({
          operation: Operation.Ready(),
          error: "Could not unlink the account. Try again."
        })
      ),
      Match.exhaustive
    )
  },

  DismissedReauthentication: ($) =>
    Operation.is("Reauthentication")($.model.operation)
      ? $.evolve({ operation: Operation.Ready() })
      : $.model
})

const view = Def.view((h, { identities, operation, error, status }) =>
  h.div.children(
    heading(h, settingsCopy.linkedAccounts),
    card(h)
      .class("gap-0 pt-0 pb-0", h.props.className)
      .children(
        cardContent(h)
          .class("pr-0 pl-0")
          .children(content(h, identities, operation)),
        error && feedback(h, "alert", error),
        status && feedback(h, "status", status)
      ),
    reauthenticationDialog(h, operation)
  )
)

export const LinkedAccounts = Def.make({ init, update, view })
