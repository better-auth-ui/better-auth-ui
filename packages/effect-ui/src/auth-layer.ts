import {
  type AdditionalField,
  type AuthConfig,
  type AuthConfigOptions,
  type AuthPluginBase,
  type AuthPluginLocalizationContext,
  resolveAuthConfig
} from "@better-auth-ui/core"
import { Array, Context, Layer } from "effect"

type PluginField = Omit<AdditionalField, "required"> & {
  readonly required?: boolean | undefined
}

type PluginInput = Omit<
  AuthPluginBase,
  "additionalFields" | "_localizationResolver"
> & {
  readonly additionalFields?: readonly PluginField[] | undefined
  readonly _localizationResolver?:
    | ((
        plugin: AuthPluginBase,
        context: AuthPluginLocalizationContext
      ) => PluginInput)
    | undefined
}

export type AuthLayerOptions = Pick<
  AuthConfigOptions,
  "authClient" | "locale" | "localization"
> & {
  /** Advisory UI only; does not configure Better Auth's password policy. */
  readonly emailAndPassword?: Readonly<
    Partial<Pick<AuthConfig["emailAndPassword"], "enabled" | "strengthMeter">>
  >
  readonly plugins?: readonly PluginInput[]
  readonly additionalFields?: readonly AdditionalField[]
}

type AuthSettingsValue = Readonly<
  Pick<AuthConfig, "authClient" | "locale" | "localization">
> & {
  readonly emailAndPassword?: {
    readonly enabled?: boolean
    readonly strengthMeter: boolean
  }
  readonly plugins: readonly AuthPluginBase[]
  readonly additionalFields: readonly AdditionalField[]
}

export class AuthSettings extends Context.Service<
  AuthSettings,
  AuthSettingsValue
>()("@better-auth-ui/effect-ui/AuthSettings") {
  static layer(options: AuthLayerOptions): Layer.Layer<AuthSettings> {
    return Layer.sync(AuthSettings, () => {
      const {
        additionalFields: appFields,
        emailAndPassword: emailOptions,
        plugins: appPlugins,
        ...config
      } = options

      const enabled = emailOptions?.enabled
      const strengthMeter = emailOptions?.strengthMeter
      const {
        authClient,
        locale,
        localization,
        emailAndPassword,
        plugins,
        additionalFields
      } = resolveAuthConfig({
        ...config,
        ...((strengthMeter !== undefined || enabled !== undefined) && {
          emailAndPassword: {
            ...(enabled !== undefined && { enabled }),
            ...(strengthMeter !== undefined && { strengthMeter })
          }
        }),
        plugins: Array.map(appPlugins ?? [], normalizePlugin),
        ...(appFields && { additionalFields: [...appFields] })
      })

      return {
        authClient,
        locale,
        localization,
        emailAndPassword: {
          ...(enabled !== undefined && { enabled: emailAndPassword.enabled }),
          strengthMeter: emailAndPassword.strengthMeter !== false
        },
        plugins,
        additionalFields: additionalFields ?? []
      }
    })
  }
}

function normalizePlugin({
  additionalFields,
  _localizationResolver,
  _localizationOverrides,
  ...metadata
}: PluginInput): AuthPluginBase {
  const plugin: AuthPluginBase = {
    ...metadata,
    ...(additionalFields && {
      // Core factories can infer `required?: undefined` on optional fields.
      additionalFields: Array.map(additionalFields, ({ required, ...field }) =>
        required === undefined ? field : { ...field, required }
      )
    }),
    ...(_localizationResolver && {
      _localizationResolver: (localized, context) =>
        normalizePlugin(_localizationResolver(localized, context))
    })
  }

  if (_localizationOverrides) {
    // Core factories store explicit overrides on a non-enumerable property.
    Object.defineProperty(plugin, "_localizationOverrides", {
      value: _localizationOverrides
    })
  }

  return plugin
}
