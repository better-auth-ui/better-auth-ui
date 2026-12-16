import { expect, it } from "vitest"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { signInFromSettings } from "./components/auth/sign-in-with-username"
import { exampleAuthRoot } from "./two-factor-root"
import {
  emailOtpDocumentHref,
  resolveEmailOtpDocumentOptions,
  isEmailOtpPage
} from "./email-otp-root"

const client = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const element = (dataset: DOMStringMap) => ({ dataset }) as HTMLElement

it("publishes only safe configured segments and public options", () => {
  expect(emailOtpDocumentHref(undefined)).toBeUndefined()
  expect(emailOtpDocumentHref({})).toBe("/auth/email-otp")
  expect(emailOtpDocumentHref({ signIn: false })).toBeUndefined()
  expect(
    resolveEmailOtpDocumentOptions({
      path: "mail-code",
      receive: "private"
    })
  ).not.toHaveProperty("receive")
  for (const path of [
    "../foo",
    "sign-in",
    "two-factor",
    "a/b",
    "a\n",
    "",
    "a".repeat(65)
  ])
    expect(() => emailOtpDocumentHref({ path })).toThrow(
      "Invalid email OTP view path"
    )
  for (const suffix of ["", "/", "?next=/", "#token"])
    expect(
      isEmailOtpPage(
        new URL(`http://localhost/auth/mail-code${suffix}`),
        "/auth/mail-code"
      )
    ).toBe(!suffix)
})

it("enables same-URL fallback only for explicitly disabled credentials and enabled OTP", () => {
  for (const [options, fallback] of [
    [undefined, false],
    [false, false],
    [{}, false],
    [{ emailAndPasswordEnabled: false }, true],
    [{ emailAndPasswordEnabled: false, signIn: false }, false]
  ] as const) {
    const root = exampleAuthRoot(
      element(
        options === undefined
          ? {}
          : { emailOtpOptions: JSON.stringify(options) }
      ),
      client
    )
    expect(root.emailOtp?.fallback ?? false).toBe(fallback)
  }
})

it("offers a localized enabled destination in both credential views only", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        for (const usernamePlugin of ["false", "{}"])
          for (const signIn of [false, true]) {
            const root = exampleAuthRoot(
              element({
                usernamePlugin,
                emailOtpOptions: JSON.stringify({
                  path: "mail-code",
                  signIn,
                  localization: { emailOtp: "Mail PIN" }
                })
              }),
              client
            )
            const component = yield* signInFromSettings.pipe(
              Effect.provide(root.settings)
            )
            const scene = yield* HtmlScene.make(component, {
              exampleLayout: true
            })
            const link = HtmlLocator.role("link", {
              name: "Continue with Mail PIN"
            })
            scene
              .expect(
                HtmlLocator.label(
                  usernamePlugin === "false" ? "Email" : "Username",
                  { exact: true }
                )
              )
              .toExist()
            const placeholder = HtmlLocator.role("button", {
              name: "Continue with Email Code"
            })
            if (signIn) {
              scene
                .expect(link)
                .toHaveAttribute("href", "/auth/mail-code")
                .expect(placeholder)
                .toBeAbsent()
            } else {
              scene.expect(link).toBeAbsent().expect(placeholder).toBeDisabled()
            }
            expect(scene.current.emitted).toStrictEqual([])
          }
      })
    )
  ))
