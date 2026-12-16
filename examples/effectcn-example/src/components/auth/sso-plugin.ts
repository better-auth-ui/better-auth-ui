import { ssoPlugin, ssoLocalization } from "@better-auth-ui/core/plugins/sso"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option, Record, Schema } from "effect"

export { ssoPlugin }

const Registration = Schema.Struct({
  emailFirst: Schema.Boolean,
  organization: Schema.Boolean,
  path: Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)),
  localization: Schema.Struct(Record.map(ssoLocalization, () => Schema.String))
})

export function readSsoOptions(settings: AuthSettings["Service"]) {
  return Array.findFirst(settings.plugins, (p) => p.id === ssoPlugin.id).pipe(
    Option.flatMap(Schema.decodeUnknownOption(Registration))
  )
}
