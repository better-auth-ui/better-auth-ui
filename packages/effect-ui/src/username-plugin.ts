import {
  usernamePlugin as coreUsernamePlugin,
  usernameLocalization,
  type UsernamePluginOptions
} from "@better-auth-ui/core/plugins/username"
import { Array, Option, Record, Schema } from "effect"
import type { AuthSettings } from "./auth-layer"

const localization = Schema.Struct(
  Record.map(usernameLocalization, () => Schema.String)
)
const resolved = Schema.Struct({
  displayUsername: Schema.Boolean,
  isUsernameAvailable: Schema.Boolean,
  minUsernameLength: Schema.Number,
  maxUsernameLength: Schema.Number,
  usernamePrefix: Schema.String,
  localization
})

export type UsernameOptions = typeof resolved.Type
export type { UsernamePluginOptions }

export const usernamePlugin = Object.assign(
  (options: UsernamePluginOptions = {}) =>
    coreUsernamePlugin({
      ...options,
      displayUsername: options.displayUsername ?? false,
      isUsernameAvailable: options.isUsernameAvailable ?? false
    }),
  { id: coreUsernamePlugin.id }
)

export function readUsernameOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<UsernameOptions> {
  return Array.findFirst(
    settings.plugins,
    (plugin) => plugin.id === usernamePlugin.id
  ).pipe(Option.map(Schema.decodeUnknownSync(resolved)))
}
