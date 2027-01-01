import { defaultAuthLocale } from "@better-auth-ui/core"
import {
  defaultPhoneNumberAdapter,
  phoneNumberLocalization
} from "@better-auth-ui/core/plugins/phone-number"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  phoneNumberPlugin,
  readPhoneNumberOptions,
  usernamePlugin,
  type AuthLayerOptions
} from "../src"

function read(...plugins: NonNullable<AuthLayerOptions["plugins"]>) {
  return Effect.runSync(
    AuthSettings.pipe(
      Effect.map(readPhoneNumberOptions),
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins,
          locale: {
            ...defaultAuthLocale,
            languageTag: "de",
            plugins: {
              phoneNumber: {
                sendCode: "Locale send",
                country: "Locale country"
              }
            }
          }
        })
      )
    )
  )
}

const paths = {
  phoneNumber: "phone-number",
  phoneNumberForgotPassword: "phone-number-forgot-password",
  phoneNumberResetPassword: "phone-number-reset-password"
}

it("does not register phone views implicitly", () => {
  expect(read(usernamePlugin())).toStrictEqual(Option.none())
})

it("resolves defaults and locale messages without enabling recovery", () => {
  expect(phoneNumberPlugin.id).toBe("phoneNumber")
  const options = Option.getOrThrow(read(phoneNumberPlugin()))
  expect(options).toMatchObject({
    adapter: defaultPhoneNumberAdapter,
    defaultCountry: "US",
    locale: "de",
    otpLength: 6,
    signIn: true,
    passwordSignIn: false,
    passwordReset: false,
    changePhoneNumber: true,
    localization: {
      ...phoneNumberLocalization,
      sendCode: "Locale send",
      country: "Locale country"
    },
    viewPaths: { auth: paths }
  })
  expect(options.countries).toBeUndefined()
  expect(options.enabledViewPaths).toStrictEqual({
    phoneNumber: paths.phoneNumber
  })
})

it("retains custom configuration, including password-only sign-in and recovery routes", () => {
  const adapter = { ...defaultPhoneNumberAdapter }
  const options = Option.getOrThrow(
    read(
      phoneNumberPlugin({
        adapter,
        countries: ["DE", "CH"],
        defaultCountry: "CH",
        locale: "de-CH",
        path: "phone",
        forgotPasswordPath: "forgot",
        resetPasswordPath: "reset",
        otpLength: 8.9,
        signIn: false,
        passwordSignIn: true,
        passwordReset: true,
        changePhoneNumber: false,
        localization: { sendCode: "Plugin send" }
      })
    )
  )
  const custom = {
    phoneNumber: "phone",
    phoneNumberForgotPassword: "forgot",
    phoneNumberResetPassword: "reset"
  }
  expect(options.adapter).toBe(adapter)
  expect(options).toMatchObject({
    countries: ["DE", "CH"],
    defaultCountry: "CH",
    locale: "de-CH",
    localization: { sendCode: "Plugin send", country: "Locale country" },
    otpLength: 8,
    signIn: false,
    passwordSignIn: true,
    passwordReset: true,
    changePhoneNumber: false,
    viewPaths: { auth: custom }
  })
  expect(options.enabledViewPaths).toStrictEqual(custom)
})

it("can register recovery without either sign-in strategy", () => {
  const options = Option.getOrThrow(
    read(
      phoneNumberPlugin({
        countries: ["DE"],
        signIn: false,
        passwordReset: true
      })
    )
  )
  expect(options.defaultCountry).toBe("DE")
  expect(options.viewPaths.auth).toStrictEqual(paths)
  expect(options.enabledViewPaths).toStrictEqual({
    phoneNumberForgotPassword: paths.phoneNumberForgotPassword,
    phoneNumberResetPassword: paths.phoneNumberResetPassword
  })
})

it("rejects inconsistent country configuration", () => {
  expect(() => phoneNumberPlugin({ countries: [] })).toThrow(
    "countries must include at least one country"
  )
  expect(() =>
    phoneNumberPlugin({ countries: ["DE"], defaultCountry: "CH" })
  ).toThrow("defaultCountry must be included in countries")
})
