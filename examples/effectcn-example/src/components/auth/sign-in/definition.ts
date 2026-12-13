import {
  localization,
  SignInFailure,
  TwoFactorMethods,
  type usernameLocalization,
  validateEmailAddress,
  validateStringLength
} from "@better-auth-ui/effect-ui"
import type { EthereumAction } from "../sign-in-ethereum"
import type { PasskeyAction } from "../passkey-plugin"
import { GuestPhase, guestMessages } from "../anonymous/anonymous-button"
import { Option, Schema } from "effect"
import { type Component, type Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const SignInViewFailure = Schema.Union([
  SignInFailure,
  Schema.Literal("usernameCredentials")
])
export type Failure = typeof SignInViewFailure.Type

export const SignInMessage = UiSchema.TaggedEnum({
  OneTapRejected: { message: Schema.Redacted(Schema.String) },
  ConfirmedOneTap: {},
  OneTapChallengeRequired: { methods: TwoFactorMethods },
  ConfirmedPasskey: {},
  ConfirmedEthereum: {},
  Submitted: {
    email: Schema.Redacted(Schema.String),
    password: Schema.Redacted(Schema.String),
    rememberMe: Schema.Boolean
  },
  ...guestMessages,
  EditedEmail: { issue: Schema.optional(Schema.String) },
  EditedPassword: { issue: Schema.optional(Schema.String) },
  ToggledPassword: {},
  ToggledRememberMe: { checked: Schema.Boolean },
  RequestedPasswordFocus: {},
  SettledPasswordFocus: {},
  Rejected: { reason: SignInViewFailure },
  Accepted: {},
  ChallengeRequired: { methods: TwoFactorMethods }
})

export const SignInProps = Schema.Struct({
  githubEnabled: Schema.optionalKey(Schema.Boolean),
  magicLinkHref: Schema.optionalKey(Schema.String),
  emailCodeHref: Schema.optionalKey(Schema.String),
  rememberMe: Schema.optional(Schema.Boolean),
  previewLayout: Schema.optional(Schema.Boolean),
  accountFooter: Schema.optionalKey(Schema.Boolean),
  exampleLayout: Schema.optional(Schema.Boolean),
  phoneNumberHref: Schema.optional(Schema.String),
  recoveryHref: Schema.optional(Schema.String),
  signUpHref: Schema.optional(Schema.String)
})

export const SignInEvent = UiSchema.TaggedEnum({ SignedIn: {} })

export const ChallengeSignInEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  ChallengeRequired: { methods: TwoFactorMethods }
})

export type UsernameCopy = Pick<
  typeof usernameLocalization,
  "username" | "usernameOrEmailPlaceholder"
>

export type SignInPresentation = {
  readonly captcha?:
    | Mount.Issued<Component.Noop, never, HTMLDivElement>
    | undefined
  readonly ethereum?: EthereumAction
  readonly passkey?: PasskeyAction
  readonly usernameCopy?: UsernameCopy | undefined
  readonly magicEntry?:
    | { readonly href: string; readonly label: string }
    | undefined
  readonly emailEntry?:
    | { readonly href: string; readonly label: string }
    | undefined
  readonly guestLabel?: string | undefined
  readonly phoneLabel?: string | undefined
}

export const Phase = UiSchema.TaggedEnum({
  Editing: {
    promptError: Schema.optionalKey(Schema.Redacted(Schema.String)),
    maybeEmailError: Schema.Option(Schema.String),
    maybePasswordError: Schema.Option(Schema.String),
    maybeError: Schema.Option(SignInViewFailure)
  },
  Pending: {},
  Accepted: {},
  Continuing: {}
})

export const editing = (
  issues: Partial<Parameters<typeof Phase.Editing>[0]> = {}
) =>
  Phase.Editing({
    maybeEmailError: Option.none(),
    maybePasswordError: Option.none(),
    maybeError: Option.none(),
    ...issues
  })

const signInModel = Schema.Struct({
  phase: Phase,
  guest: Schema.optionalKey(GuestPhase),
  visible: Schema.Boolean,
  remembered: Schema.Boolean
})
export type SignInModel = typeof signInModel.Type

const signInContract = {
  props: SignInProps,
  model: signInModel,
  message: SignInMessage,
  restore: false
} as const

export const SignInDefinition = Html.component({
  ...signInContract,
  name: "SignIn",
  events: SignInEvent
})

export const ChallengeSignInDefinition = Html.component({
  ...signInContract,
  name: "ChallengeSignIn",
  events: ChallengeSignInEvent
})

export const copy = localization.auth

export const passwordInput = Html.ref("SignInPassword", "input")

export const minLength = 8
export const maxLength = 128

const checkEmail = (value: string) =>
  validateEmailAddress(value, {
    requiredMessage: copy.fieldRequired,
    invalidMessage: copy.invalidEmail
  })?.message

export const checkPassword = (value: string) =>
  validateStringLength(value, {
    requiredMessage: copy.fieldRequired,
    minLength,
    maxLength,
    minLengthMessage: copy.tooShort.replace(
      "{{min}}",
      globalThis.String(minLength)
    ),
    maxLengthMessage: copy.tooLong.replace(
      "{{max}}",
      globalThis.String(maxLength)
    )
  })?.message

export function checkIdentifier(value: string, usernameEnabled: boolean) {
  const identifier = value.trim()
  const usesEmail = !usernameEnabled || identifier.includes("@")
  const email = usernameEnabled ? identifier : value
  const usernameIssue = identifier ? undefined : copy.fieldRequired

  return usesEmail ? checkEmail(email) : usernameIssue
}
