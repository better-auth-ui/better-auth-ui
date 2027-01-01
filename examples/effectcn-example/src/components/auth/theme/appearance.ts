import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Option, Schema } from "effect"
import { BrowserHost, Html } from "effect/ui/html"
import { appearance } from "../settings/appearance"
import {
  AccountSettingsDef,
  AccountSettingsEvent,
  Message
} from "../settings/definition"
import { readThemeOptions } from "../theme-plugin"

export type AppearanceProps = { readonly className?: string }

// Share the account fragment but do not start account reads for a standalone card.
const Card = Html.component({
  name: "Appearance",
  props: AccountSettingsDef.props,
  model: Schema.Null,
  message: Message,
  events: AccountSettingsEvent
}).make({
  init: () => null,
  update: ($, message) =>
    Message.is("PickedTheme")(message)
      ? $.emit(AccountSettingsEvent.ThemeChanged({ theme: message.theme }))
      : $.model,
  view: (h) => appearance(h, h.props.className)
})

/** Mount the registered card in the current scope; refresh after host-owned state changes. */
export function Appearance(host: HTMLElement, props: AppearanceProps = {}) {
  return Effect.gen(function* () {
    const binding = Option.getOrThrow(readThemeOptions(yield* AuthSettings))
    const current = () => ({ ...binding.props(), ...props })
    const page = yield* BrowserHost.mountEffect(Card, current(), host, {
      head: false,
      onEmit: (event) => {
        if (AccountSettingsEvent.is("ThemeChanged")(event)) {
          binding.setTheme(event.theme)
          page.setProps(current())
        }
      }
    })
    return {
      refresh: () => {
        page.setProps(current())
      }
    }
  })
}
