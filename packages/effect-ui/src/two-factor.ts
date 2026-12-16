import { createAuthPlugin } from "@better-auth-ui/core"
import {
  twoFactorPlugin as coreTwoFactorPlugin,
  twoFactorLocalization,
  type TwoFactorPluginOptions
} from "@better-auth-ui/core/plugins/two-factor"
import { Array, Record, Schema } from "effect"
import type { AuthSettings } from "./auth-layer"

type TwoFactorOptions = Pick<
  TwoFactorPluginOptions,
  | "path"
  | "backupCodes"
  | "codeLength"
  | "trustDevice"
  | "localization"
  | "allowPasswordless"
  | "enrollmentMethods"
>

export const twoFactorPlugin = Object.assign(
  createAuthPlugin(coreTwoFactorPlugin.id, (options: TwoFactorOptions = {}) => {
    const {
      viewPaths,
      backupCodes,
      codeLength,
      trustDevice,
      localization,
      allowPasswordless,
      enrollmentMethods
    } = coreTwoFactorPlugin(options)
    return {
      viewPaths,
      backupCodes,
      codeLength,
      trustDevice,
      localization,
      allowPasswordless,
      enrollmentMethods
    }
  }),
  {
    // Both installed views and the root decode the same partial copy contract.
    Localization: Schema.Struct(
      Record.map(twoFactorLocalization, () => Schema.optionalKey(Schema.String))
    )
  }
)

export function hasTwoFactorPlugin(
  settings: Pick<AuthSettings["Service"], "plugins">
): boolean {
  return Array.some(settings.plugins, ({ id }) => id === coreTwoFactorPlugin.id)
}

export const TwoFactorMethods = Schema.Array(Schema.Literals(["totp", "otp"]))
