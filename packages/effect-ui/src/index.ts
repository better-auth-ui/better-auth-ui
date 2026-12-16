import { Command } from "effect/ui"
import { Data, Effect, Layer, Match, Redacted, Schema } from "effect"
import {
  type AuthClient,
  getAuthErrorCode,
  type SignInEmailParams
} from "@better-auth-ui/core"
import type {
  SignInUsernameParams,
  UsernameAuthClient
} from "@better-auth-ui/core/plugins/username"
import {
  isTwoFactorRedirect,
  parseTwoFactorMethods
} from "@better-auth-ui/core/plugins/two-factor"
import { AuthSettings, type AuthLayerOptions } from "./auth-layer"
import { withCaptcha, type CaptchaTake } from "./captcha"
import { outcomeCase, withOutcomeCases } from "./outcome-schema"
import { TwoFactorMethods } from "./two-factor"

export {
  hasTwoFactorPlugin,
  twoFactorPlugin,
  TwoFactorMethods
} from "./two-factor"

export {
  usernamePlugin,
  readUsernameOptions,
  type UsernameOptions,
  type UsernamePluginOptions
} from "./username-plugin"

export {
  passkeyPlugin,
  passkeyLocalization,
  type PasskeyOptions,
  type PasskeyAuthenticatorAttachment,
  type PasskeyLocalization,
  type PasskeyPluginOptions,
  readPasskeyOptions,
  isConditionalMediationAvailable,
  withPasskeyAutoFill,
  SignInPasskey,
  SignInPasskeyOutcome,
  signInPasskeyLayer
} from "./passkey"

export { signInSiwe, type SiweClient } from "./siwe"
export {
  siwePlugin,
  type SiwePluginOptions
} from "@better-auth-ui/core/plugins/siwe"

export {
  magicLinkPlugin,
  magicLinkLocalization,
  type MagicLinkOptions,
  type MagicLinkLocalization,
  type MagicLinkPluginOptions,
  readMagicLinkOptions,
  RequestMagicLink,
  RequestMagicLinkOutcome,
  requestMagicLinkLayer
} from "./magic-link"

export {
  oneTapPlugin,
  promptOneTap,
  readOneTapOptions,
  type OneTapClient,
  type OneTapOptions,
  type OneTapPluginOptions,
  type OneTapView
} from "./one-tap"

export {
  anonymousPlugin,
  type AnonymousPluginOptions,
  readAnonymousOptions,
  SignInAnonymous,
  SignInAnonymousOutcome,
  signInAnonymousLayer
} from "./anonymous"

export {
  phoneNumberPlugin,
  readPhoneNumberOptions,
  type PhoneNumberOptions,
  type PhoneNumberPluginOptions
} from "./phone-number-plugin"

export {
  SendPhoneNumberOtp,
  SendPhoneNumberOtpOutcome,
  type SendPhoneNumberOtpResult,
  VerifyPhoneNumberOtp,
  VerifyPhoneNumberOtpOutcome,
  type VerifyPhoneNumberOtpResult,
  sendPhoneNumberOtpLayer,
  verifyPhoneNumberOtpLayer
} from "./phone-number"

export {
  SignInPhoneNumber,
  SignInPhoneNumberOutcome,
  signInPhoneNumberLayer,
  RequestPhoneNumberPasswordReset,
  RequestPhoneNumberPasswordResetOutcome,
  requestPhoneNumberPasswordResetLayer,
  ResetPhoneNumberPassword,
  ResetPhoneNumberPasswordOutcome,
  resetPhoneNumberPasswordLayer
} from "./phone-number-password"

export {
  AccountPhoneState,
  ReadAccountPhone,
  SendAccountPhoneOtp,
  VerifyAccountPhone,
  RemoveAccountPhone,
  phoneNumberAccountLayer
} from "./phone-number-account"

export {
  type ThemeMode,
  ThemeModeValue,
  ThemePresentation,
  themeModes,
  defaultThemePresentation
} from "./theme-plugin"

export { evaluatePasswordStrength } from "@better-auth-ui/core"
export { usernameLocalization } from "@better-auth-ui/core/plugins/username"

export {
  localization,
  validateEmailAddress,
  validateStringLength
} from "@better-auth-ui/core"

export {
  SessionState,
  SessionStatus,
  SignOut,
  SignOutOutcome,
  sessionStatusLayer,
  signOutLayer
} from "./session"

export { AuthSettings, type AuthLayerOptions } from "./auth-layer"
export {
  ssoPlugin,
  type SsoPluginOptions,
  type SsoAuthClient
} from "@better-auth-ui/core/plugins/sso"
export {
  dashPlugin,
  type DashPluginOptions,
  type DashAuthClient
} from "@better-auth-ui/core/plugins/dash"
export {
  billingPlugin,
  type BillingPluginOptions,
  type BillingAdapter,
  type BillingScope
} from "@better-auth-ui/core/plugins/billing"

export {
  baseAuthViewPaths,
  type OrganizationAuthViewPaths
} from "./auth-view-paths"

export {
  type OrganizationOptions,
  type OrganizationPluginOptions,
  type OrganizationPresentation,
  type OrganizationViewPaths,
  organizationAuthViewPaths,
  organizationPlugin,
  readOrganizationOptions,
  readOrganizationPresentation,
  resolveOrganizationAuthViewPaths
} from "./organization-plugin"

export {
  AccountImage,
  AccountMutationOutcome,
  AccountProfile,
  AccountSession,
  AccountSettingsState,
  ConfirmAccountEmailChange,
  ReadAccountSettings,
  RemoveAccountSession,
  RequestAccountEmailChange,
  SwitchAccountSession,
  UpdateAccountProfile,
  accountSettingsApiPath,
  accountSettingsLayer
} from "./account-settings"

export {
  ChangeSecurityPassword,
  LinkSecurityAccount,
  MutateSecuritySettings,
  ReadSecurityAccountsDetailed,
  ReadSecuritySessionsDetailed,
  ReadSecuritySettings,
  RevokeOtherSecuritySessions,
  RevokeSecuritySession,
  SecurityAccountsReadOutcome,
  SecurityLinkedAccount,
  SecuritySession,
  SecuritySessionsReadOutcome,
  SecuritySettingsMutationOutcome,
  SecuritySettingsState,
  UnlinkSecurityAccount,
  securitySettingsApiPath,
  securitySettingsLayer
} from "./security-settings"

/** @deprecated Use `AuthSettings.layer(options)` instead. */
export function authLayer(
  options: AuthLayerOptions
): Layer.Layer<AuthSettings> {
  return AuthSettings.layer(options)
}

export { type CaptchaBinding, type CaptchaTake, withCaptcha } from "./captcha"

export {
  SignUpEmail,
  SignUpEmailDetailed,
  SignUpEmailDetailedOutcome,
  SignUpOutcome,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  signUpEmailDetailedLayer,
  signUpEmailLayer,
  signUpWithEmailDetailedLayer,
  signUpWithEmailLayer
} from "./sign-up-email"

export { projectSignUpFields, type SignUpFieldValues } from "./sign-up-fields"

export {
  RequestPasswordReset,
  RequestPasswordResetOutcome,
  requestPasswordResetLayer
} from "./request-password-reset"

export {
  RequestPasswordResetOtp,
  RequestPasswordResetOtpOutcome,
  requestPasswordResetOtpLayer
} from "./request-password-reset-otp"

export {
  ResetPassword,
  ResetPasswordDetailed,
  ResetPasswordDetailedOutcome,
  resetPasswordDetailedLayer,
  ResetPasswordOutcome,
  resetPasswordLayer
} from "./reset-password"

export {
  ResetPasswordOtp,
  ResetPasswordOtpDetailed,
  ResetPasswordOtpDetailedOutcome,
  resetPasswordOtpDetailedLayer,
  ResetPasswordOtpOutcome,
  resetPasswordOtpLayer
} from "./reset-password-otp"

export {
  SendVerificationEmail,
  SendVerificationEmailOutcome,
  sendVerificationEmailLayer
} from "./send-verification-email"

export {
  SendVerificationOtp,
  SendVerificationOtpOutcome,
  VerifyEmailOtp,
  VerifyEmailOtpOutcome,
  sendVerificationOtpLayer,
  verifyEmailOtpLayer
} from "./verify-email-otp"
export {
  EntryEmailOtpPurpose,
  RequestEntryEmailOtp,
  RequestEntryEmailOtpOutcome,
  SignInEmailOtp,
  SignInEmailOtpOutcome,
  VerifySignUpEmailOtp,
  VerifySignUpEmailOtpOutcome,
  requestEntryEmailOtpLayer,
  signInEmailOtpLayer,
  verifySignUpEmailOtpLayer
} from "./email-otp-entry"
export {
  SignUpEmailOtpContinuation,
  SignUpEmailOtpContinuationOutcome,
  signUpEmailOtpContinuationLayer,
  SignUpWithEmailOtpContinuation,
  signUpWithEmailOtpContinuationLayer
} from "./signup-email-otp-continuation"
export {
  emailOtpPlugin,
  emailOtpLocalization,
  readEmailOtpOptions,
  type EmailOtpOptions,
  type EmailOtpLocalization,
  type EmailOtpPluginOptions
} from "./email-otp-plugin"
export {
  RequestAddressOtpOutcome,
  ConfirmNewAddressOtpOutcome,
  RequestCurrentAddressOtp,
  RequestNewAddressOtp,
  ConfirmNewAddressOtp,
  emailOtpChangeAddressLayer,
  type EmailOtpChangeAddressClient
} from "./email-otp-change-address"

export const SignInFailure = Schema.Literals([
  "credentials",
  "rateLimited",
  "unavailable"
])

const cases = {
  Accepted: outcomeCase("Accepted", {}),
  ChallengeRequired: outcomeCase("ChallengeRequired", {
    methods: TwoFactorMethods
  }),
  Rejected: outcomeCase("Rejected", { reason: SignInFailure })
}

export const SignInOutcome = withOutcomeCases(
  Schema.Union([
    cases.Accepted.member,
    cases.ChallengeRequired.member,
    cases.Rejected.member
  ]),
  {
    Accepted: cases.Accepted.constructor,
    ChallengeRequired: cases.ChallengeRequired.constructor,
    Rejected: cases.Rejected.constructor
  }
)

class InvalidCredentials extends Data.TaggedError("InvalidCredentials") {}

class RateLimited extends Data.TaggedError("RateLimited") {}

class SignInUnavailable extends Data.TaggedError("SignInUnavailable") {}

type SignInError = InvalidCredentials | RateLimited | SignInUnavailable

const rejectSignIn = Match.type<SignInError>().pipe(
  Match.tagsExhaustive({
    InvalidCredentials: () =>
      SignInOutcome.cases.Rejected.make({ reason: "credentials" }),
    RateLimited: () =>
      SignInOutcome.cases.Rejected.make({ reason: "rateLimited" }),
    SignInUnavailable: () =>
      SignInOutcome.cases.Rejected.make({ reason: "unavailable" })
  })
)

export class SignInEmail extends Command.Service<SignInEmail>()(
  "auth/SignInEmail",
  {
    args: {
      email: Schema.Redacted(Schema.String),
      password: Schema.Redacted(Schema.String),
      rememberMe: Schema.Boolean
    },
    success: SignInOutcome
  }
) {
  static readonly layer: Layer.Layer<SignInEmail, never, AuthSettings> =
    AuthSettings.pipe(
      Effect.map(({ authClient }) => signInEmailLayer(authClient)),
      Layer.unwrap
    )
}

/** Consume a form-local CAPTCHA response for one email request, never for session reads. */
export function captchaSignInEmailLayer(
  client: Pick<AuthClient, "signIn" | "getSession">,
  take: CaptchaTake
): Layer.Layer<SignInEmail> {
  return signInEmailLayer(client, take)
}

/** Adapt a vanilla Better Auth client without retaining response or session payloads. */
export function signInEmailLayer(
  client: Pick<AuthClient, "signIn" | "getSession">,
  take?: CaptchaTake
): Layer.Layer<SignInEmail> {
  return SignInEmail.toLayer(({ email, password, rememberMe }) =>
    Effect.tryPromise({
      try: async (signal): Promise<typeof SignInOutcome.Type> => {
        const params = {
          email: Redacted.value(email),
          password: Redacted.value(password),
          rememberMe,
          fetchOptions: { signal, throw: true }
        } satisfies SignInEmailParams<AuthClient>

        const signedIn = await withCaptcha(take, params, (input) =>
          client.signIn.email(input)
        )
        if (isTwoFactorRedirect(signedIn)) {
          return SignInOutcome.cases.ChallengeRequired.make({
            methods: parseTwoFactorMethods(signedIn.twoFactorMethods)
          })
        }

        const { data } = await client.getSession({
          query: { disableCookieCache: true },
          fetchOptions: { signal }
        })

        const signedInUserId = signedIn.user.id
        return typeof signedInUserId === "string" &&
          signedInUserId.length > 0 &&
          data?.session.userId === signedInUserId &&
          data.user.id === signedInUserId
          ? SignInOutcome.cases.Accepted.make({})
          : SignInOutcome.cases.Rejected.make({ reason: "unavailable" })
      },
      catch: (cause): SignInError => {
        const code = getAuthErrorCode(cause)

        let failure: SignInError
        if (code === "INVALID_EMAIL_OR_PASSWORD") {
          failure = new InvalidCredentials()
        } else if (
          cause &&
          typeof cause === "object" &&
          "status" in cause &&
          cause.status === 429
        ) {
          failure = new RateLimited()
        } else {
          failure = new SignInUnavailable()
        }

        return failure
      }
    }).pipe(Effect.orElseSucceed(rejectSignIn))
  )
}

/** Optional Username plugin command, separate from the email-only Layer. */
export class SignInUsername extends Command.Service<SignInUsername>()(
  "auth/SignInUsername",
  {
    args: {
      username: Schema.Redacted(Schema.String),
      password: Schema.Redacted(Schema.String),
      rememberMe: Schema.Boolean
    },
    success: SignInOutcome
  }
) {}

/** Adapt a Better Auth client configured with `usernameClient()`. */
export function signInUsernameLayer(
  client: Pick<UsernameAuthClient, "signIn" | "getSession">,
  take?: CaptchaTake
): Layer.Layer<SignInUsername> {
  return SignInUsername.toLayer(({ username, password, rememberMe }) =>
    Effect.tryPromise({
      try: async (signal): Promise<typeof SignInOutcome.Type> => {
        const params = {
          username: Redacted.value(username),
          password: Redacted.value(password),
          rememberMe,
          fetchOptions: { signal, throw: true }
        } satisfies SignInUsernameParams<UsernameAuthClient>

        const signedIn = await withCaptcha(take, params, (input) =>
          client.signIn.username(input)
        )
        if (isTwoFactorRedirect(signedIn)) {
          return SignInOutcome.cases.ChallengeRequired.make({
            methods: parseTwoFactorMethods(signedIn.twoFactorMethods)
          })
        }

        const signedInUserId = signedIn.user.id
        const { data } = await client.getSession({
          query: { disableCookieCache: true },
          fetchOptions: { signal }
        })

        return typeof signedInUserId === "string" &&
          signedInUserId.length > 0 &&
          data?.session.userId === signedInUserId &&
          data.user.id === signedInUserId
          ? SignInOutcome.cases.Accepted.make({})
          : SignInOutcome.cases.Rejected.make({ reason: "unavailable" })
      },
      catch: (cause): SignInError => {
        const code = getAuthErrorCode(cause)

        const status =
          cause && typeof cause === "object" && "status" in cause
            ? cause.status
            : undefined

        let failure: SignInError
        if (status === 429) {
          failure = new RateLimited()
        } else if (status === 422 || code === "INVALID_USERNAME_OR_PASSWORD") {
          failure = new InvalidCredentials()
        } else {
          failure = new SignInUnavailable()
        }

        return failure
      }
    }).pipe(Effect.orElseSucceed(rejectSignIn))
  )
}
