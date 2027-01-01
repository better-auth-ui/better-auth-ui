import type { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { Option } from "effect"
import type { Component } from "effect/ui"
import { readAccount } from "./read-account"
import {
  Account,
  AccountFormDef,
  AccountSettingsEvent,
  Email,
  Message,
  Notice,
  Pending,
  type Model,
  type Operation
} from "./shared-definition"

type FormMessage = typeof Message.Type
type FormEvents = typeof AccountSettingsEvent.Type
type FormProps = typeof AccountFormDef.props.Type

export type FormHandlers<Tag extends FormMessage["_tag"], Commands = never> = {
  readonly [K in Tag]: FormHandler<K, Commands>
}

type FormHandler<Tag extends FormMessage["_tag"], Commands = never> = (
  context: Component.Update<Model, FormMessage, FormEvents, FormProps>,
  message: Extract<FormMessage, { readonly _tag: Tag }>
) => Model | Component.Step<Model, FormMessage, FormEvents, Commands>

export const ignoreUpdate: FormHandler<FormMessage["_tag"]> = ($) => $.model

export const details = {
  profile: {
    done: "Profile updated.",
    failed: "Could not update your profile."
  },
  upload: { done: "Avatar changed.", failed: "Could not upload your avatar." },
  delete: { done: "Avatar deleted.", failed: "Could not delete your avatar." },
  email: {
    done: "Email changed.",
    failed: "Could not verify the code. Try again."
  },
  switch: { done: "Account switched.", failed: "Could not switch accounts." },
  remove: {
    done: "Account signed out.",
    failed: "Could not sign out of the account."
  }
} satisfies globalThis.Record<Operation, { done: string; failed: string }>

export const busy = (model: Model) =>
  !Pending.is("Idle")(model.pending) ||
  Email.is("Requesting")(model.email) ||
  Email.is("Confirming")(model.email)

export const canMutate = (model: Model) =>
  Account.is("Available")(model.account) && !busy(model)

export const settledMutation = (result: "confirmed" | "unconfirmed") =>
  Message.SettledMutation({ confirmed: result === "confirmed" })

export const readSettled: FormHandler<"SettledRead"> = AccountFormDef.update(
  "SettledRead",
  ($, { account }) => {
    const { pending, revision } = $.model
    if (Account.is("SignedOut")(account)) {
      return $.evolve({
        account,
        pending: Pending.Idle(),
        email: Email.Editing(),
        notice: Notice.Quiet()
      }).emit(AccountSettingsEvent.SignedOut())
    }
    if (Account.is("Unavailable")(account)) {
      return $.evolve({
        account,
        pending: Pending.Idle(),
        email: Email.Editing(),
        notice: Notice.Failed({ text: "Could not load account settings." })
      })
    }
    if (Pending.is("Refreshing")(pending) && Account.is("Available")(account)) {
      return $.evolve({
        account,
        pending: Pending.Idle(),
        notice: Notice.Success({ text: details[pending.operation].done }),
        revision: revision + 1
      }).emit(AccountSettingsEvent.AccountChanged())
    }
    return $.evolve({
      account,
      pending: Pending.Idle(),
      revision: revision + 1
    })
  }
)

export const mutationSettled: FormHandler<
  "SettledMutation",
  ReadAccountSettings
> = AccountFormDef.update("SettledMutation", ($, { confirmed }) => {
  const { email, pending } = $.model
  if (!Pending.is("Mutating")(pending)) {
    return $.model
  }

  const { operation } = pending
  if (confirmed) {
    const resetEmail =
      operation === "email" || operation === "switch" || operation === "remove"
    return $.evolve({
      pending: Pending.Refreshing({ operation }),
      email: resetEmail ? Email.Editing() : email
    }).run(readAccount())
  }

  const nextEmail = Email.is("Confirming")(email)
    ? Email.Verifying({ address: email.address, attempt: email.attempt + 1 })
    : email
  return $.evolve({
    pending: Pending.Idle(),
    notice: Notice.Failed({ text: details[operation].failed }),
    email: nextEmail
  })
})

export const menuUpdates: FormHandlers<"OpenedMenu" | "ClosedMenu"> = {
  OpenedMenu: AccountFormDef.update("OpenedMenu", ($, { id }) =>
    canMutate($.model) ? $.evolve({ maybeMenu: Option.some(id) }) : $.model
  ),

  ClosedMenu: AccountFormDef.update("ClosedMenu", ($, { id }) =>
    Option.exists($.model.maybeMenu, (opened) => opened === id)
      ? $.evolve({ maybeMenu: Option.none() })
      : $.model
  )
}

export const retriedRead: FormHandler<"RetriedRead", ReadAccountSettings> =
  AccountFormDef.update("RetriedRead", ($) =>
    Account.is("Unavailable")($.model.account)
      ? $.evolve({ account: Account.Loading(), notice: Notice.Quiet() }).run(
          readAccount()
        )
      : $.model
  )
