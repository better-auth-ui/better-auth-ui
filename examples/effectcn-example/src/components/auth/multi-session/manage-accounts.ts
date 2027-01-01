import {
  multiSessionPlugin,
  type MultiSessionLocalization
} from "@better-auth-ui/core/plugins/multi-session"
import { Array, Effect, Option, Schema } from "effect"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Command, UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  AccountSettingsDef,
  MultiSessionLabels,
  AccountSettingsEvent
} from "../settings/definition"
import { classNameProp } from "../settings/shared-definition"
import { init } from "../settings/init"
import { sessionUpdate } from "../settings/update"
import { manageAccounts } from "../settings/manage-accounts"
import {
  accountPending,
  feedback,
  maybeAccountSnapshot
} from "../settings/shared-view"

const props = Schema.Struct(classNameProp)
export type ManageAccountsProps = typeof props.Type

const Accounts = AccountSettingsDef.make({
  init,
  update: sessionUpdate,
  view: (h, model) =>
    h.div.class("flex w-full flex-col gap-4 md:gap-6").children(
      manageAccounts(h, {
        sessions: Option.match(maybeAccountSnapshot(model), {
          onNone: () => [],
          onSome: ({ sessions }) => sessions
        }),
        maybeOpen: model.maybeMenu,
        pending: accountPending(model),
        className: h.props.className
      }),
      ...feedback(h, model)
    )
})

export function makeManageAccounts(localization: MultiSessionLocalization) {
  return Html.component({
    name: "ManageAccounts",
    props,
    model: Schema.Null,
    message: AccountSettingsEvent,
    events: AccountSettingsEvent,
    restore: false
  }).make({
    init: () => null,
    update: ($, event) => $.emit(event),
    view: (h) =>
      Accounts(h, {
        props: { theme: "system", multiSession: localization, ...h.props },
        onEmit: {
          AccountChanged: () => AccountSettingsEvent.AccountChanged(),
          SignedOut: () => AccountSettingsEvent.SignedOut(),
          ThemeChanged: () => undefined
        }
      })
  })
}

export function readMultiSessionLabels(
  settings: Pick<AuthSettings["Service"], "plugins">
) {
  return Array.findFirst(
    settings.plugins,
    (plugin) => plugin.id === multiSessionPlugin.id
  ).pipe(
    Option.flatMap((plugin) =>
      Schema.decodeUnknownOption(MultiSessionLabels)(plugin.localization)
    )
  )
}

const ReadLabels = Command.make("auth/ReadMultiSessionLabels", {}, () =>
  Effect.serviceOption(AuthSettings).pipe(
    Effect.map(Option.flatMap(readMultiSessionLabels))
  )
)
const Labels = Schema.Option(MultiSessionLabels)

const Message = UiSchema.TaggedEnum({
  ResolvedLabels: { labels: Labels },
  AccountChanged: {},
  SignedOut: {}
})

export function registeredSessionComponent<R>(
  name: string,
  render: (
    h: Html.H<typeof Message.Type>,
    labels: MultiSessionLocalization,
    props: ManageAccountsProps
  ) => View.Content<typeof Message.Type, R>
) {
  return Html.component({
    name,
    props,
    model: Labels,
    message: Message,
    events: AccountSettingsEvent,
    restore: false
  }).make({
    init: ($) =>
      $.set(Option.none()).run(
        ReadLabels.make().pipe(
          Command.map((labels) => Message.ResolvedLabels({ labels }))
        )
      ),
    update: {
      ResolvedLabels: ($, { labels }) => $.set(labels),

      AccountChanged: ($) => $.emit(AccountSettingsEvent.AccountChanged()),

      SignedOut: ($) => $.emit(AccountSettingsEvent.SignedOut())
    },
    view: (h, labels) =>
      Option.match(labels, {
        onNone: () => h.div.attr("hidden", ""),
        onSome: (localization) => render(h, localization, h.props)
      })
  })
}

export const sessionEvents = {
  AccountChanged: () => Message.AccountChanged(),
  SignedOut: () => Message.SignedOut(),
  ThemeChanged: () => undefined
}

export const ManageAccounts = registeredSessionComponent(
  "RegisteredManageAccounts",
  (h, labels, cardProps) =>
    Accounts(h, {
      props: { theme: "system", multiSession: labels, ...cardProps },
      onEmit: sessionEvents
    })
)
