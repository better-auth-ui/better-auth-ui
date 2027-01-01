import { Schema } from "effect"
import { Html } from "effect/ui/html"
import {
  AccountSettingsEvent,
  Message,
  ModelSchema,
  ThemeValue,
  classNameProp,
  formProps
} from "./shared-definition"
import { accountCompositionProps } from "./definition"
import { init } from "./init"
import { update } from "./update"
import { accountView } from "./view"

const props = Schema.Struct({
  theme: ThemeValue,
  accountHref: Schema.optionalKey(Schema.String),
  securityHref: Schema.optionalKey(Schema.String),
  hideNav: Schema.optionalKey(Schema.Boolean),
  ...accountCompositionProps,
  ...classNameProp,
  ...formProps
})
export type SettingsProps = typeof props.Type

const SettingsDef = Html.component({
  name: "Settings",
  props,
  model: ModelSchema,
  message: Message,
  events: AccountSettingsEvent,
  restore: false
})

const view = SettingsDef.view((h, model) => accountView(h, model, h.props))

export const Settings = SettingsDef.make({ init, update, view })
