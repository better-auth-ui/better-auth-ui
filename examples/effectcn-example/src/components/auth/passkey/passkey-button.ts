import type { AuthView } from "@better-auth-ui/core"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoundPasskeyButton, passkeyButtonSettings } from "../passkey-plugin"

// AuthView is augmentable: plugin-defined view keys are also valid strings.
const View = Schema.declare<AuthView>(
  (value): value is AuthView => typeof value === "string"
)
const Props = Schema.Struct({ view: Schema.optional(View) })
export type PasskeyButtonProps = typeof Props.Type

const Settings = Schema.NullOr(
  Schema.Struct({
    autoFill: Schema.Boolean,
    label: Schema.String,
    error: Schema.String
  })
)
class ReadSettings extends Command.Service<ReadSettings>()(
  "auth/ReadPasskeyButtonSettings",
  { args: {}, success: Settings }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const settings = passkeyButtonSettings(yield* AuthSettings)

      return () => Effect.succeed(settings)
    })
  )
}
const Message = UiSchema.TaggedEnum({
  LoadedSettings: { settings: Settings },
  ConfirmedPasskey: {}
})
const Event = UiSchema.TaggedEnum({ SignedIn: {} })

const Button = Html.component({
  name: "PasskeyButton",
  props: Props,
  model: Settings,
  message: Message,
  events: Event,
  restore: false
}).make({
  init: ($) =>
    $.set(null).run(
      ReadSettings.make().pipe(
        Command.map((settings) => Message.LoadedSettings({ settings }))
      )
    ),
  update: {
    LoadedSettings: ($, { settings }) => $.set(settings),
    ConfirmedPasskey: ($) => $.emit(Event.SignedIn())
  },
  view: (h, settings) =>
    settings && h.props.view !== "signUp"
      ? BoundPasskeyButton(h, {
          props: { ...settings, disabled: false },
          onEmit: { SignedIn: () => Message.ConfirmedPasskey() }
        })
      : h.div.attr("hidden", "")
})

export const PasskeyButton = Component.provide(Button, ReadSettings.layer)
