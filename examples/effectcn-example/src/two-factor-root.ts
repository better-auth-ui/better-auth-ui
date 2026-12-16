import {
  deviceAuthorizationPlugin,
  readDeviceAuthorizationOptions
} from "./components/auth/device-authorization-plugin"
import { deviceAuthorizationLocalization } from "@better-auth-ui/core/plugins/device-authorization"
import {
  magicLinkPlugin,
  readMagicLinkOptions
} from "./components/auth/magic-link-plugin"
import {
  getProviderId,
  getProviderName,
  type AuthSocialProvider
} from "@better-auth-ui/core"
import {
  multiSessionPlugin,
  readMultiSessionOptions
} from "./components/auth/multi-session-plugin"
import { MultiSessionLabels } from "./components/auth/settings/definition"
import { fixtureApiKeyPlugin } from "./organization-api-key-host"
import { deleteUserPlugin } from "./components/auth/delete-user-plugin"
import { passkeyPlugin } from "./components/auth/passkey-plugin"
import {
  fixtureContinuationMeta,
  twoFactorDestinationPaths
} from "./auth-redirect"
import { readMagicLinkDocumentOptions } from "./magic-link-root"
import { emailOtpFlowLayers } from "./email-otp-flow-layers"
import {
  readEmailOtpDocumentOptions,
  emailOtpDocumentHref
} from "./email-otp-root"
import { publicSignInPath, publicSignUpPath } from "./public-navigation-meta"
import { readThemeOptions, themePlugin } from "./components/auth/theme-plugin"
import type { ExampleThemes } from "./example-user-menu"
import {
  anonymousPlugin,
  readAnonymousOptions
} from "./components/auth/anonymous-plugin"
import {
  readPhoneNumberDocumentOptions,
  phoneNumberSignInHref
} from "./phone-number-root"
import { lastLoginMethodPlugin } from "./components/auth/last-login-method-plugin"
import { exampleUsernamePlugins } from "./username-root"
import { slugPattern } from "./organization-route-config"
import type { PhoneNumberAuthClient } from "@better-auth-ui/core/plugins/phone-number"
import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username"
import {
  siwePlugin,
  type SiwePluginOptions,
  oneTapPlugin,
  type OneTapPluginOptions,
  AuthSettings,
  TwoFactorMethods,
  ThemeModeValue,
  emailOtpPlugin,
  readEmailOtpOptions,
  requestEntryEmailOtpLayer,
  signInEmailOtpLayer,
  ThemePresentation,
  readPhoneNumberOptions,
  phoneNumberPlugin,
  phoneNumberAccountLayer,
  sendPhoneNumberOtpLayer,
  signInPhoneNumberLayer,
  verifyPhoneNumberOtpLayer,
  readUsernameOptions,
  signInAnonymousLayer,
  twoFactorPlugin,
  type AuthLayerOptions
} from "@better-auth-ui/effect-ui"
import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/client"
import {
  anonymousClient,
  emailOTPClient,
  phoneNumberClient,
  lastLoginMethodClient,
  usernameClient
} from "better-auth/client/plugins"
import { Array, Effect, Layer, Option, Record, Redacted, Schema } from "effect"

function hasLastLoginMethod(document?: Document) {
  return (
    isFixtureDocument(document) &&
    !!document?.head.querySelector(
      'meta[name="fixture-last-login-method"][content="enabled"]'
    )
  )
}

const lastMethodClients = (document?: Document) =>
  hasLastLoginMethod(document)
    ? [
        lastLoginMethodClient({
          cookieName: "better-auth-effect-example.last_used_login_method"
        })
      ]
    : []

export const createExampleClient = (
  document?: Document,
  launcher = false
): UsernameAuthClient =>
  launcher || hasLocalPasskeys(document)
    ? createAuthClient({
        plugins: [
          usernameClient(),
          ...lastMethodClients(document),
          passkeyClient()
        ]
      })
    : createAuthClient({
        plugins: [usernameClient(), ...lastMethodClients(document)]
      })

const ChallengeOptions = Schema.Struct({
  viewPaths: Schema.Struct({
    auth: Schema.Struct({ twoFactor: Schema.String })
  }),
  enrollmentMethods: TwoFactorMethods,
  allowPasswordless: Schema.Boolean,
  localization: twoFactorPlugin.Localization,
  codeLength: Schema.Number,
  backupCodes: Schema.Boolean,
  trustDevice: Schema.Boolean
})

const RootConfiguration = Schema.Union([
  Schema.Literal(false),
  Schema.Struct({
    // The disposable provider accepts six digits; the installed UI also supports
    // other lengths when the consuming application's provider matches them.
    path: Schema.optionalKey(
      Schema.String.check(Schema.isPattern(slugPattern), Schema.isMaxLength(64))
    ),
    localization: Schema.optionalKey(twoFactorPlugin.Localization),
    enrollmentMethods: Schema.optionalKey(Schema.mutable(TwoFactorMethods)),
    allowPasswordless: Schema.optionalKey(Schema.Boolean),
    codeLength: Schema.optionalKey(Schema.Literal(6)),
    backupCodes: Schema.optionalKey(Schema.Boolean),
    trustDevice: Schema.optionalKey(Schema.Boolean)
  })
])

type AuthNavigation = {
  readonly socialProviders: readonly AuthSocialProvider[]
  readonly redirectTo: string
}

const defaultNavigation: AuthNavigation = {
  socialProviders: ["github"],
  redirectTo: twoFactorDestinationPaths.account
}

function isFixtureDocument(document?: Document) {
  return !!document?.head.querySelector(
    `meta[name="${fixtureContinuationMeta.name}"][content="${fixtureContinuationMeta.content}"]`
  )
}

function hasLocalPasskeys(document?: Document) {
  return (
    document?.location.hostname === "localhost" && isFixtureDocument(document)
  )
}

// The example opts in by default. A host can configure each #app independently
// of server capability with data-two-factor-plugin (false or a JSON object).
export function exampleAuthRoot(
  element: HTMLElement,
  authClient: AuthLayerOptions["authClient"],
  themes?: ExampleThemes,
  navigation: AuthNavigation = defaultNavigation,
  oneTap?: OneTapPluginOptions,
  siwe?: SiwePluginOptions
) {
  const launcher = element.dataset["exampleLauncher"] === "true"
  const configured = Schema.decodeUnknownSync(RootConfiguration)(
    JSON.parse(element.dataset["twoFactorPlugin"] ?? "{}")
  )
  const anonymous = Schema.decodeUnknownSync(
    Schema.Union([
      Schema.Literal(false),
      Schema.Struct({
        localization: Schema.optionalKey(
          Schema.Struct({ continueAsGuest: Schema.optionalKey(Schema.String) })
        )
      })
    ])
  )(JSON.parse(element.dataset["anonymousPlugin"] ?? "false"))
  const themeConfiguration = Schema.decodeUnknownSync(
    Schema.Union([
      Schema.Literal(false),
      Schema.Struct({
        themes: Schema.optionalKey(Schema.Array(ThemeModeValue)),
        localization: Schema.optionalKey(
          Schema.Struct(
            Record.map(ThemePresentation.fields.localization.fields, (field) =>
              Schema.optionalKey(field)
            )
          )
        )
      })
    ])
  )(JSON.parse(element.dataset["themePlugin"] ?? "{}"))
  const multiSession = Schema.decodeUnknownSync(
    Schema.Union([
      Schema.Literal(false),
      Schema.Struct({
        localization: Schema.optionalKey(
          Schema.Struct(
            Record.map(MultiSessionLabels.fields, (field) =>
              Schema.optionalKey(field)
            )
          )
        )
      })
    ])
  )(
    JSON.parse(
      element.dataset["multiSessionPlugin"] ?? (launcher ? "{}" : "false")
    )
  )
  const deviceMarker = element.dataset["deviceAuthorization"]
  const deviceOptions =
    deviceMarker &&
    Schema.decodeUnknownSync(
      Schema.Struct({
        path: Schema.optionalKey(
          Schema.String.check(Schema.isPattern(slugPattern))
        ),
        userCodeLength: Schema.optionalKey(Schema.Int),
        localization: Schema.optionalKey(
          Schema.Struct(
            Record.map(deviceAuthorizationLocalization, () =>
              Schema.optionalKey(Schema.String)
            )
          )
        )
      })
    )(JSON.parse(deviceMarker))
  const phoneOptions = readPhoneNumberDocumentOptions(element)
  const emailOptions =
    launcher && element.dataset["emailOtpOptions"] === undefined
      ? {
          emailVerification: true,
          passwordReset: true,
          changeEmail: true,
          emailAndPasswordEnabled: true,
          localization: {}
        }
      : readEmailOtpDocumentOptions(element)
  const magicOptions =
    readMagicLinkDocumentOptions(element) ??
    (launcher
      ? {
          path: "magic-link",
          sentPath: "magic-link-sent",
          emailAndPasswordEnabled: true
        }
      : undefined)
  const emailAndPasswordEnabled =
    magicOptions?.emailAndPasswordEnabled ??
    emailOptions?.emailAndPasswordEnabled ??
    phoneOptions?.emailAndPasswordEnabled
  const settings = AuthSettings.pipe(
    Effect.provide(
      AuthSettings.layer({
        authClient,
        ...(element.dataset["requiredSignupDepartment"] === "true" && {
          additionalFields: [
            {
              name: "department",
              label: "Department",
              type: "string",
              required: true,
              signUp: true
            }
          ]
        }),
        ...(emailAndPasswordEnabled !== undefined && {
          emailAndPassword: { enabled: emailAndPasswordEnabled }
        }),
        plugins: [
          ...(themes && themeConfiguration !== false
            ? [
                themePlugin({
                  ...themeConfiguration,
                  getTheme: themes.getTheme,
                  setTheme: themes.setTheme
                })
              ]
            : []),
          ...(multiSession === false ? [] : [multiSessionPlugin(multiSession)]),
          ...(anonymous === false ? [] : [anonymousPlugin(anonymous)]),
          ...exampleUsernamePlugins(element),
          ...(hasLastLoginMethod(element.ownerDocument)
            ? [lastLoginMethodPlugin()]
            : []),
          ...(deviceOptions ? [deviceAuthorizationPlugin(deviceOptions)] : []),
          ...(element.dataset["securitySettings"] === "true"
            ? [
                fixtureApiKeyPlugin,
                deleteUserPlugin({
                  sendDeleteAccountVerification:
                    element.dataset["deleteVerification"] === "true"
                })
              ]
            : []),
          ...(siwe ? [siwePlugin(siwe)] : []),
          ...(oneTap ? [oneTapPlugin(oneTap)] : []),
          ...(launcher || hasLocalPasskeys(element.ownerDocument)
            ? [passkeyPlugin()]
            : []),
          ...(emailOptions
            ? [
                emailOtpPlugin({
                  ...emailOptions,
                  localization: {
                    ...(emailOptions.emailVerification && {
                      codeSentTo:
                        "If a code was sent to {{email}}, enter it below."
                    }),
                    ...emailOptions.localization
                  }
                })
              ]
            : []),
          ...(phoneOptions ? [phoneNumberPlugin(phoneOptions)] : []),
          ...(magicOptions ? [magicLinkPlugin(magicOptions)] : []),
          ...(configured === false ? [] : [twoFactorPlugin(configured)])
        ]
      })
    ),
    Effect.runSync
  )
  const plugin = Array.findFirst(
    settings.plugins,
    ({ id }) => id === "twoFactor"
  ).pipe(Option.map(Schema.decodeUnknownSync(ChallengeOptions)))
  return {
    deviceAuthorization: Option.getOrUndefined(
      readDeviceAuthorizationOptions(settings)
    ),
    magicLink: readMagicLinkOptions(settings).pipe(
      Option.map((options) => ({
        href: `/auth/${options.viewPaths.auth.magicLink}`,
        sentHref: `/auth/${options.viewPaths.auth.magicLinkSent}`,
        props: {
          callbackURL: Redacted.make(navigation.redirectTo),
          socialProviders: Array.map(
            navigation.socialProviders,
            (provider) => ({
              id: getProviderId(provider),
              name: getProviderName(provider)
            })
          )
        },
        label: settings.localization.auth.continueWith.replace(
          "{{provider}}",
          () => options.localization.magicLink
        ),
        fallback: settings.emailAndPassword?.enabled === false
      })),
      Option.getOrUndefined
    ),
    emailOtpFlows: Option.match(readEmailOtpOptions(settings), {
      onNone: () => undefined,
      onSome: emailOtpFlowLayers
    }),
    emailOtp: readEmailOtpOptions(settings).pipe(
      Option.filter((options) => options.signIn),
      Option.map(() => {
        const client = createAuthClient({ plugins: [emailOTPClient()] })
        return {
          signInHref: emailOtpDocumentHref(emailOptions),
          fallback: settings.emailAndPassword?.enabled === false,
          props:
            settings.emailAndPassword?.enabled === false
              ? {}
              : {
                  signUpHref: publicSignUpPath,
                  socialProviders: [
                    {
                      name: settings.localization.auth.password,
                      href: publicSignInPath
                    }
                  ]
                },
          layer: Layer.merge(
            requestEntryEmailOtpLayer(client),
            signInEmailOtpLayer(client)
          )
        }
      }),
      Option.getOrUndefined
    ),
    multiSession: Option.getOrUndefined(readMultiSessionOptions(settings)),
    themeBinding: Option.getOrUndefined(readThemeOptions(settings)),
    settings: Layer.succeed(AuthSettings, settings),
    phoneNumber: readPhoneNumberOptions(settings).pipe(
      Option.map((options) => {
        const client: PhoneNumberAuthClient = createAuthClient({
          plugins: [phoneNumberClient()]
        })
        return {
          client,
          options,
          accountLayer: options.changePhoneNumber
            ? phoneNumberAccountLayer(client)
            : undefined,
          fallback:
            settings.emailAndPassword?.enabled === false &&
            (options.signIn || options.passwordSignIn),
          signInHref: phoneNumberSignInHref(
            options.enabledViewPaths.phoneNumber
          ),
          layer: Layer.mergeAll(
            signInPhoneNumberLayer(client),
            sendPhoneNumberOtpLayer(client),
            verifyPhoneNumberOtpLayer(client)
          )
        }
      }),
      Option.getOrUndefined
    ),
    plugin,
    guestLayer:
      anonymous === false
        ? Layer.empty
        : signInAnonymousLayer(
            createAuthClient({ plugins: [anonymousClient()] })
          ),
    guestLabel: Option.getOrUndefined(readAnonymousOptions(settings))
      ?.localization.continueAsGuest,
    usernameOptions: Option.getOrUndefined(readUsernameOptions(settings))
  }
}

export type ExampleAuthRoot = ReturnType<typeof exampleAuthRoot>
