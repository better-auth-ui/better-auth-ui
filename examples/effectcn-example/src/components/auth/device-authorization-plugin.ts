import {
  deviceAuthorizationPlugin,
  deviceAuthorizationLocalization
} from "@better-auth-ui/core/plugins/device-authorization"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option, Record, Schema } from "effect"

export { deviceAuthorizationPlugin }

const Registration = Schema.Struct({
  localization: Schema.Struct(
    Record.map(deviceAuthorizationLocalization, () => Schema.String)
  ),
  userCodeLength: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: 191 })
  ),
  viewPaths: Schema.Struct({
    auth: Schema.Struct({
      deviceAuthorization: Schema.String.check(
        Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
      )
    })
  })
})

export type DeviceOptions = typeof Registration.Type

export function readDeviceAuthorizationOptions(
  settings: AuthSettings["Service"]
) {
  return Array.findFirst(
    settings.plugins,
    (p) => p.id === deviceAuthorizationPlugin.id
  ).pipe(Option.flatMap(Schema.decodeUnknownOption(Registration)))
}

export function deviceHref(options: DeviceOptions) {
  return `/auth/${options.viewPaths.auth.deviceAuthorization}`
}

export function deviceReturn(url: URL, options: DeviceOptions) {
  const match = /^#device=([A-Z0-9]+)$/u.exec(url.hash)
  const code = match?.[1]
  if (!code || code.length !== options.userCodeLength) return undefined
  return `${deviceHref(options)}?user_code=${code}`
}
