import {
  phoneNumberPlugin,
  type PhoneNumberPluginOptions
} from "@better-auth-ui/core/plugins/phone-number"
import { Schema } from "effect"
import { baseAuthViewPaths, slugPattern } from "./organization-route-config.ts"
import { isCleanPage } from "./password-recovery-otp-route.ts"

export type PhoneNumberDocumentOptions = Pick<
  PhoneNumberPluginOptions,
  | "path"
  | "forgotPasswordPath"
  | "resetPasswordPath"
  | "changePhoneNumber"
  | "signIn"
  | "passwordSignIn"
  | "passwordReset"
> & { readonly emailAndPasswordEnabled?: boolean }

const Configuration = Schema.Union([
  Schema.Literal(false),
  Schema.Struct({
    emailAndPasswordEnabled: Schema.optionalKey(Schema.Boolean),
    changePhoneNumber: Schema.optionalKey(Schema.Boolean),
    passwordSignIn: Schema.optionalKey(Schema.Boolean),
    passwordReset: Schema.optionalKey(Schema.Boolean),
    signIn: Schema.optionalKey(Schema.Boolean),
    path: Schema.optionalKey(Schema.String),
    forgotPasswordPath: Schema.optionalKey(Schema.String),
    resetPasswordPath: Schema.optionalKey(Schema.String)
  })
])

export function resolvePhoneNumberDocumentOptions(
  options: PhoneNumberDocumentOptions
) {
  const plugin = phoneNumberPlugin(options)
  const {
    phoneNumber: path,
    phoneNumberForgotPassword,
    phoneNumberResetPassword
  } = plugin.viewPaths.auth
  const paths = [path, phoneNumberForgotPassword, phoneNumberResetPassword]
  const reserved = new Set([
    ...Object.values<string>(baseAuthViewPaths),
    "forgot-password",
    "reset-password",
    "accept-invitation"
  ])
  if (
    new Set(paths).size !== paths.length ||
    paths.some(
      (segment) =>
        segment.match(slugPattern)?.[0] !== segment ||
        segment.length > 64 ||
        reserved.has(segment)
    )
  ) {
    throw new Error("Invalid phone-number view path")
  }
  return {
    signIn: plugin.signIn,
    ...(options.changePhoneNumber !== undefined && {
      changePhoneNumber: options.changePhoneNumber
    }),
    ...(options.passwordSignIn !== undefined && {
      passwordSignIn: plugin.passwordSignIn
    }),
    ...(options.passwordReset !== undefined && {
      passwordReset: plugin.passwordReset
    }),
    path,
    ...(options.forgotPasswordPath !== undefined && {
      forgotPasswordPath: phoneNumberForgotPassword
    }),
    ...(options.resetPasswordPath !== undefined && {
      resetPasswordPath: phoneNumberResetPassword
    }),
    ...(options.emailAndPasswordEnabled !== undefined && {
      emailAndPasswordEnabled: options.emailAndPasswordEnabled
    })
  }
}

export function readPhoneNumberDocumentOptions(element: HTMLElement) {
  const config = Schema.decodeUnknownSync(Configuration)(
    JSON.parse(element.dataset["phoneNumberPlugin"] ?? "false")
  )
  return config === false
    ? undefined
    : resolvePhoneNumberDocumentOptions({
        ...config,
        changePhoneNumber: config.changePhoneNumber === true
      })
}

export function phoneNumberSignInHref(segment: string | undefined) {
  return segment === undefined ? undefined : `/auth/${segment}`
}

export function phoneNumberDocumentHrefs(
  options: PhoneNumberDocumentOptions | undefined
) {
  if (!options) return []
  const plugin = phoneNumberPlugin(options)
  const paths = plugin.viewPaths.auth
  return [
    ...(plugin.signIn || plugin.passwordSignIn ? [paths.phoneNumber] : []),
    ...(plugin.passwordReset
      ? [paths.phoneNumberForgotPassword, paths.phoneNumberResetPassword]
      : [])
  ].map((segment) => `/auth/${segment}`)
}

export function isPhoneNumberSignInPage(url: URL, href: string | undefined) {
  return href !== undefined && isCleanPage(url, href)
}
