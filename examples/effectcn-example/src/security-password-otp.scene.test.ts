import { localization } from "@better-auth-ui/core"
import { ObservePasswordValidation } from "./components/auth/settings/security/password-validation"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import { AuthSettings, emailOtpPlugin } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  setPasswordOtpFromSettings,
  SetPasswordOtpEvent
} from "./components/auth/email-otp/set-password-otp"
import { EstablishOtpPassword } from "./components/auth/email-otp/set-password-otp-commands"
import { securityPasswordFromSettings } from "./mount-security-settings"
import {
  ReadSecurityAccounts,
  RequestSecurityPasswordReset
} from "./components/auth/settings/security/commands"

const resolve = (...plugins: ReturnType<typeof emailOtpPlugin>[]) =>
  Effect.runSync(
    setPasswordOtpFromSettings.pipe(
      Effect.provide(
        AuthSettings.layer({ authClient: createAuthClient(), plugins })
      )
    )
  )
const button = (name: string) => HtmlLocator.role("button", { name })

const submit = (otp: string) => ({
  fields: { otp, newPassword: "disposable-test-password" },
  entries: []
})

it.each([
  { enabled: false, credential: false },
  { enabled: true, credential: true },
  { enabled: true, credential: false }
])(
  "registers in the social-only slot: enabled=$enabled credential=$credential",
  ({ enabled, credential }) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const page = yield* securityPasswordFromSettings.pipe(
            Effect.provide(
              AuthSettings.layer({
                authClient: createAuthClient(),
                plugins: [emailOtpPlugin({ passwordReset: enabled })]
              })
            )
          )
          const scene = yield* HtmlScene.make(page, { passwordReset: "link" })
          scene.resolve(ReadSecurityAccounts, {
            _tag: "Loaded",
            email: Redacted.make("private@example.test"),
            accounts: credential
              ? [{ id: "owner", providerId: "credential" }]
              : []
          })
          expect(
            Scene.children(scene.current.view()).some(
              (child) => child.key === "set-password-otp"
            )
          ).toBe(enabled && !credential)
          if (credential)
            scene
              .expectMount(
                ObservePasswordValidation({
                  policy: {
                    confirmPassword: false,
                    minLength: 8,
                    maxLength: 128
                  }
                })
              )
              .expectMount(
                ObservePasswordStrength({
                  copy: localization.auth,
                  minLength: 8
                })
              )
              .expect(HtmlLocator.label("Current password", { exact: true }))
              .toExist()
          else if (!enabled)
            scene
              .expect(HtmlLocator.role("button", { name: "Send reset link" }))
              .toExist()
        })
      )
    )
)

it("requires an enabled password reset plugin", () => {
  expect(resolve()).toStrictEqual(Option.none())
  expect(resolve(emailOtpPlugin())).toStrictEqual(Option.none())
})
it("only reports a credential after explicit proof, not request acknowledgement", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const component = Option.getOrThrow(
          resolve(
            emailOtpPlugin({
              passwordReset: true,
              otpLength: 4,
              localization: { sendCode: "Request proof" }
            })
          )
        )
        const scene = yield* HtmlScene.make(component, {})

        const form = Locator.tag("form")
        scene
          .click(button("Request proof"))
          .expectExact(RequestSecurityPasswordReset.make({ method: "otp" }))
          .resolve(RequestSecurityPasswordReset, "confirmed")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(form, "submit", submit("19"))
          .expectExact()
          .expect(Locator.text("Enter the 4-digit code"))
          .toExist()
          .fire(form, "submit", submit("0192"))
          .expectExact(
            EstablishOtpPassword.make({
              otp: Redacted.make("0192"),
              newPassword: Redacted.make("disposable-test-password")
            })
          )
          .resolve(EstablishOtpPassword, "unconfirmed")
          .expect(HtmlLocator.role("alert"))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(form, "submit", submit("0192"))
          .resolve(EstablishOtpPassword, "established")
          .emitted(SetPasswordOtpEvent.PasswordEstablished())
      })
    )
  ))
