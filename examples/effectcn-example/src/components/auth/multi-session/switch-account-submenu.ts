import type { MultiSessionLocalization } from "@better-auth-ui/core/plugins/multi-session"
import { registeredSessionComponent, sessionEvents } from "./manage-accounts"
import {
  AccountSession,
  ReadAccountSettings,
  SwitchAccountSession
} from "@better-auth-ui/effect-ui"
import { Array, Match, Redacted, Schema } from "effect"
import { AccountSettingsEvent } from "../settings/definition"
import { currentAccountFirst } from "../settings/manage-accounts"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  ThemeValue,
  UserButtonMenu,
  UserButtonPropsSchema,
  type UserButtonProps
} from "../../user/user-button"

const props = Schema.Struct({ className: Schema.optional(Schema.String) })
export type SwitchAccountSubmenuProps = typeof props.Type
const Sessions = Schema.Redacted(Schema.Array(AccountSession))
const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Loading: {},
  Ready: { sessions: Sessions },
  Switching: { sessions: Sessions },
  Unavailable: {},
  Failed: { sessions: Sessions }
})
const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Loaded: { sessions: Sessions },
  FailedRead: {},
  SignedOut: {},
  Selected: { sessionId: Schema.String },
  Settled: { confirmed: Schema.Boolean },
  ChangedTheme: { theme: ThemeValue }
})
const Def = Html.component({
  name: "SwitchAccountSubmenu",
  props,
  model: Phase,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})

const update = Def.update({
  Opened: ($) => {
    if (!Phase.is("Closed")($.model)) return $.model
    return $.set(Phase.Loading()).run(
      ReadAccountSettings.make().pipe(
        Command.map((result) =>
          Match.value(result).pipe(
            Match.tagsExhaustive({
              Loaded: ({ sessions }) =>
                Message.Loaded({
                  sessions: Redacted.make(currentAccountFirst(sessions))
                }),
              SignedOut: () => Message.SignedOut(),
              Unavailable: () => Message.FailedRead()
            })
          )
        )
      )
    )
  },

  Closed: ($) => {
    if (Phase.is("Switching")($.model)) return $.model

    return Phase.is("Loading")($.model)
      ? $.set(Phase.Closed()).run(Command.interrupt(ReadAccountSettings))
      : Phase.Closed()
  },

  Loaded: ($, { sessions }) =>
    Phase.is("Loading")($.model) ? Phase.Ready({ sessions }) : $.model,

  FailedRead: ($) =>
    Phase.is("Loading")($.model) ? Phase.Unavailable() : $.model,

  SignedOut: ($) =>
    $.set(Phase.Closed()).emit(AccountSettingsEvent.SignedOut()),

  Selected: ($, { sessionId }) => {
    const phase = $.model
    if (!Phase.is("Ready")(phase) && !Phase.is("Failed")(phase)) return phase
    if (
      !Array.some(
        Redacted.value(phase.sessions),
        (row) => row.sessionId === sessionId && !row.active
      )
    )
      return phase
    return $.set(Phase.Switching({ sessions: phase.sessions })).run(
      SwitchAccountSession.make({ sessionId }).pipe(
        Command.map((result) =>
          Message.Settled({ confirmed: result === "confirmed" })
        )
      )
    )
  },

  Settled: ($, { confirmed }) => {
    if (!Phase.is("Switching")($.model)) return $.model
    return confirmed
      ? $.set(Phase.Closed()).emit(AccountSettingsEvent.AccountChanged())
      : Phase.Failed({ sessions: $.model.sessions })
  },

  ChangedTheme: ($, { theme }) =>
    $.emit(AccountSettingsEvent.ThemeChanged({ theme }))
})

const render = Def.fragment(
  (
    h,
    phase: typeof Phase.Type,
    labels: MultiSessionLocalization,
    button?: UserButtonProps
  ) =>
    UserButtonMenu(h, {
      props: {
        ...(button ?? h.props),
        switchMenu: {
          standalone: !button,
          label: labels.switchAccount,
          addAccount: labels.addAccount,
          href: button?.signInHref ?? "/auth/sign-in",
          open: !Phase.is("Closed")(phase),
          loading: Phase.is("Loading")(phase),
          pending: Phase.is("Switching")(phase),
          sessions: "sessions" in phase ? phase.sessions : Redacted.make([]),
          ...(Phase.is("Unavailable")(phase) && {
            error: "Could not load account settings."
          }),
          ...(Phase.is("Failed")(phase) && {
            error: "Could not switch accounts."
          })
        }
      },
      onEmit: {
        OpenedSwitcher: () => Message.Opened(),
        ClosedSwitcher: () => Message.Closed(),
        PickedSession: ({ sessionId }) => Message.Selected({ sessionId }),
        ThemeChanged: ({ theme }) => Message.ChangedTheme({ theme }),
        PickedMenuItem: () => undefined
      }
    })
)

export function makeSwitchAccountSubmenu(labels: MultiSessionLocalization) {
  return Def.make({
    init: () => Phase.Closed(),
    update,
    view: (h, phase) => render(h, phase, labels)
  })
}
export const SwitchAccountSubmenu = registeredSessionComponent(
  "RegisteredSwitchAccountSubmenu",
  (h, labels, triggerProps) =>
    makeSwitchAccountSubmenu(labels)(h, {
      props: triggerProps,
      onEmit: sessionEvents
    })
)

export function makeMultiSessionUserButton(labels: MultiSessionLocalization) {
  return Html.component({
    name: "MultiSessionUserButton",
    props: UserButtonPropsSchema,
    model: Phase,
    message: Message,
    events: AccountSettingsEvent,
    restore: false
  }).make({
    init: () => Phase.Closed(),
    update,
    view: (h, phase) => render(h, phase, labels, h.props)
  })
}
