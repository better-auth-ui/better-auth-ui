import { defaultAuthLocale } from "@better-auth-ui/core"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { expect, it } from "vitest"
import { AuthSettings, type AuthLayerOptions, usernamePlugin } from "../src"
import {
  emailOtpLocalization,
  emailOtpPlugin,
  readEmailOtpOptions,
  type EmailOtpLocalization
} from "../src/email-otp-plugin"

function resolve(
  plugins: NonNullable<AuthLayerOptions["plugins"]>,
  rootMessages: Partial<EmailOtpLocalization> = {}
) {
  return Effect.runSync(
    AuthSettings.pipe(
      Effect.map(readEmailOtpOptions),
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins,
          locale: { ...defaultAuthLocale, plugins: { emailOtp: rootMessages } }
        })
      )
    )
  )
}

it("keeps Email OTP absent even when the root supplies plugin messages", () => {
  expect(resolve([usernamePlugin()], { code: "Root code" })).toStrictEqual(
    Option.none()
  )
})

it("resolves core defaults and all twelve messages with their interpolation slots", () => {
  const resolved = Option.getOrThrow(
    resolve([usernamePlugin(), emailOtpPlugin()])
  )
  expect(emailOtpPlugin.id).toBe("emailOtp")
  expect(resolved).toStrictEqual({
    signIn: true,
    disableSignUp: true,
    emailVerification: false,
    passwordReset: false,
    changeEmail: false,
    verifyCurrentEmail: false,
    otpLength: 6,
    localization: emailOtpLocalization,
    viewPaths: { auth: { emailOtp: "email-otp" } },
    enabledViewPaths: { emailOtp: "email-otp" }
  })
  expect(Object.keys(resolved.localization).sort()).toStrictEqual([
    "code",
    "codeLengthMismatch",
    "codeSent",
    "codeSentTo",
    "confirmCurrentEmail",
    "confirmEmailDescription",
    "confirmNewEmail",
    "emailOtp",
    "emailVerified",
    "sendCode",
    "useDifferentEmail",
    "verifyCode"
  ])
  expect(resolved.localization.codeSentTo).toContain("{{email}}")
  expect(resolved.localization.confirmEmailDescription).toContain("{{email}}")
  expect(resolved.localization.codeLengthMismatch).toContain("{{length}}")
})

it("resolves all nine custom options without enabling the configured sign-in path", () => {
  const resolved = Option.getOrThrow(
    resolve(
      [
        emailOtpPlugin({
          path: "entry",
          otpLength: 8.9,
          signIn: false,
          disableSignUp: false,
          emailVerification: true,
          passwordReset: true,
          changeEmail: true,
          verifyCurrentEmail: true,
          localization: { codeSentTo: "Plugin {{email}}" }
        }),
        usernamePlugin()
      ],
      { codeSentTo: "Root {{email}}", codeLengthMismatch: "Root {{length}}" }
    )
  )
  expect(resolved).toStrictEqual({
    signIn: false,
    disableSignUp: false,
    emailVerification: true,
    passwordReset: true,
    changeEmail: true,
    verifyCurrentEmail: true,
    otpLength: 8,
    localization: {
      ...emailOtpLocalization,
      codeSentTo: "Plugin {{email}}",
      codeLengthMismatch: "Root {{length}}"
    },
    viewPaths: { auth: { emailOtp: "entry" } },
    enabledViewPaths: {}
  })
})

it("enables the configured path when sign-in is on", () => {
  expect(
    Option.getOrThrow(resolve([emailOtpPlugin({ path: "access" })]))
      .enabledViewPaths
  ).toStrictEqual({ emailOtp: "access" })
})
