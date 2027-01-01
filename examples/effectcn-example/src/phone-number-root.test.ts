import { expect, it } from "vitest"
import { createExampleClient, exampleAuthRoot } from "./two-factor-root"
import { isPhoneNumberSignInPage } from "./phone-number-root"

function root(config?: string) {
  const dataset: DOMStringMap = {}
  if (config !== undefined) dataset["phoneNumberPlugin"] = config
  const element = { dataset } as HTMLElement
  return exampleAuthRoot(element, createExampleClient())
}

it("uses the phone fallback only for an enabled phone route with explicit password disablement", () => {
  expect(root("{}").phoneNumber?.fallback).toBe(false)
  expect(root('{"emailAndPasswordEnabled":false}').phoneNumber?.fallback).toBe(
    true
  )
  expect(
    root('{"emailAndPasswordEnabled":false,"signIn":false}').phoneNumber
      ?.fallback
  ).toBe(false)
})

it("installs account phone commands only for a root with explicit permission", () => {
  for (const marker of [
    undefined,
    "false",
    "{}",
    '{"changePhoneNumber":false}'
  ]) {
    const phone = root(marker).phoneNumber
    expect(phone?.accountLayer).toBeUndefined()
    expect(phone?.options.changePhoneNumber ?? false).toBe(false)
  }
  const phone = root('{"changePhoneNumber":true,"signIn":false}').phoneNumber
  expect(phone?.options.changePhoneNumber).toBe(true)
  expect(phone?.accountLayer).toBeDefined()
  expect(phone?.signInHref).toBeUndefined()
})

it("keeps configured recovery routes independent of sign-in", () => {
  const phone = root(
    JSON.stringify({
      signIn: false,
      passwordReset: true,
      forgotPasswordPath: "mobile-help",
      resetPasswordPath: "mobile-reset"
    })
  ).phoneNumber
  expect(phone?.options.enabledViewPaths).toStrictEqual({
    phoneNumberForgotPassword: "mobile-help",
    phoneNumberResetPassword: "mobile-reset"
  })
  expect(phone?.signInHref).toBeUndefined()
})

it.each([
  { path: "reset-password" },
  { forgotPasswordPath: "sign-up" },
  { resetPasswordPath: "two-factor" },
  { forgotPasswordPath: "same", resetPasswordPath: "same" },
  { path: "mobile", resetPasswordPath: "mobile" },
  { resetPasswordPath: "unsafe/path" }
])("rejects conflicting or invalid phone destinations %#", (config) => {
  expect(() => root(JSON.stringify(config))).toThrow(
    "Invalid phone-number view path"
  )
})

it("keeps phone registration per root and admits only its clean enabled path", () => {
  const legacy = root()
  expect(legacy.usernameOptions).toBeDefined()
  expect(legacy.guestLabel).toBeUndefined()
  expect(legacy.phoneNumber).toBeUndefined()
  expect(root("false").phoneNumber).toBeUndefined()
  expect(root("{}").phoneNumber?.signInHref).toBe("/auth/phone-number")
  expect(root('{"signIn":false}').phoneNumber?.signInHref).toBeUndefined()
  const phone = root('{"path":"mobile"}').phoneNumber
  expect(phone?.options.enabledViewPaths.phoneNumber).toBe("mobile")
  expect(phone?.signInHref).toBe("/auth/mobile")
  const admits = (path: string) =>
    isPhoneNumberSignInPage(
      new URL(path, "http://fixture.test"),
      phone?.signInHref
    )
  expect(admits("/auth/mobile")).toBe(true)
  for (const path of [
    "/auth/phone-number",
    "/auth/mobile/",
    "/auth/mobile?",
    "/auth/mobile#"
  ])
    expect(admits(path)).toBe(false)
})
