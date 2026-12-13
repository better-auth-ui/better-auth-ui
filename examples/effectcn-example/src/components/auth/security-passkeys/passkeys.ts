import { AuthSettings, passkeyLocalization } from "@better-auth-ui/effect-ui"
import { Effect, Option, Record, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { attachmentField, managementFromSettings } from "./client"
import { ConfiguredPasskeys } from "./configured-card"

export { makePasskeys } from "./configured-card"

const Props = Schema.Struct({ className: Schema.optionalKey(Schema.String) })
export type PasskeysProps = typeof Props.Type
const Options = Schema.NullOr(
  Schema.Struct({
    ...attachmentField,
    localization: Schema.Struct(
      Record.map(passkeyLocalization, () => Schema.String)
    )
  })
)
const readOptions = Effect.serviceOption(AuthSettings).pipe(
  Effect.map((maybeSettings) =>
    maybeSettings.pipe(
      Option.flatMap(managementFromSettings),
      Option.map(({ options }) => options)
    )
  )
)
export const PasskeysEnabled = Command.make("PasskeysEnabled", {}, () =>
  readOptions.pipe(Effect.map(Option.isSome))
)
const ReadOptions = Command.make("ReadPasskeysOptions", {}, () =>
  readOptions.pipe(Effect.map(Option.getOrNull))
)
const Message = UiSchema.TaggedEnum({ ResolvedOptions: { options: Options } })

export const Passkeys = Html.component({
  name: "PublicPasskeys",
  props: Props,
  model: Options,
  message: Message,
  restore: false
}).make({
  init: ($) =>
    $.set(null).run(
      ReadOptions.make().pipe(
        Command.map((options) => Message.ResolvedOptions({ options }))
      )
    ),
  update: { ResolvedOptions: ($, { options }) => $.set(options) },
  view: (h, options) =>
    options
      ? ConfiguredPasskeys(h, { props: { ...options, ...h.props } })
      : h.div.attr("hidden", "")
})
