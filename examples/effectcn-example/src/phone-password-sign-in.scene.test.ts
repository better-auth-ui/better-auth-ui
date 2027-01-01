import {
  AuthSettings,
  phoneNumberPlugin,
  SendPhoneNumberOtp,
  VerifyPhoneNumberOtp,
  SignInPhoneNumber,
  SignInPhoneNumberOutcome
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { MessageLog } from "effect/ui"
import { createPhoneNumberValue } from "@better-auth-ui/core/plugins/phone-number"
import { expect, it } from "vitest"
import {
  phoneNumberSignInFromSettings,
  PhoneNumberSignInMessage,
  PhoneNumberSignInEvent
} from "./components/auth/phone-number/phone-number-sign-in"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const form = Locator.tag("form")
const button = (name: string) => HtmlLocator.role("button", { name })
const password = "fixture-only-passphrase"
const submit = {
  fields: { password },
  entries: [["password", password]] as [string, string][]
}
const command = SignInPhoneNumber.make({
  phoneNumber: Redacted.make("+12025550100"),
  password: Redacted.make(password),
  rememberMe: false
})
const configured = (signIn: boolean, passwordReset: boolean) =>
  phoneNumberSignInFromSettings.pipe(
    Effect.provide(
      AuthSettings.layer({
        authClient,
        plugins: [
          phoneNumberPlugin({
            signIn,
            passwordSignIn: true,
            passwordReset,
            forgotPasswordPath: "recover-mobile",
            localization: { forgotPassword: "Recover by phone" }
          })
        ]
      })
    ),
    Effect.map(Option.getOrThrow)
  )
const sceneFor = (signIn: boolean, passwordReset: boolean) =>
  Effect.flatMap(configured(signIn, passwordReset), (component) =>
    HtmlScene.make(component, {})
  )

it("confirms password login without encoding the phone or credential", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* TestHost.mount(yield* configured(false, false), {})
        const draft = createPhoneNumberValue("2025550100", "US")
        root.send(
          PhoneNumberSignInMessage.EditedPhone({ draft: Redacted.make(draft) })
        )
        root.send(
          PhoneNumberSignInMessage.SubmittedPassword({
            password: Redacted.make(password),
            rememberMe: false
          })
        )
        yield* TestHost.settle
        expect(root.emitted).toStrictEqual([PhoneNumberSignInEvent.SignedIn()])
        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          root.log().map((entry) => encoder.encode(entry))
        )
        expect(history).toContain("~redacted")
        expect(
          [password, "2025550100", draft.display].some((value) =>
            history.includes(value)
          )
        ).toBe(false)
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(
        SendPhoneNumberOtp.toLayer(() => Effect.die("Unexpected send"))
      ),
      Effect.provide(
        VerifyPhoneNumberOtp.toLayer(() => Effect.die("Unexpected verify"))
      ),
      Effect.provide(
        SignInPhoneNumber.toLayer(() =>
          Effect.succeed(SignInPhoneNumberOutcome.cases.Accepted.make({}))
        )
      )
    )
  ))

it("switches only when both modes are enabled and continues verification without resending", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* sceneFor(true, true)
        const link = HtmlLocator.role("link", { name: "Recover by phone" })
        scene
          .expect(link)
          .toBeAbsent()
          .click(button("Use a password"))
          .expect(link)
          .toHaveAttribute("href", "/auth/recover-mobile")
          .click(button("Use a verification code"))
          .expect(link)
          .toBeAbsent()
          .click(button("Use a password"))
          .fire(Locator.attr("name", "phoneNumber"), "input", {
            value: "2025550100"
          })
          .fire(form, "submit", submit)
          .expectExact(command)
          .resolve(
            SignInPhoneNumber,
            SignInPhoneNumberOutcome.cases.VerificationRequired.make({})
          )
          .expect(button("Resend in 60s"))
          .toBeDisabled()
          .expect(link)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("keeps password-only rejections unauthenticated and emits only the genuine continuation outcome", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* sceneFor(false, false)
        scene
          .expect(button("Use a verification code"))
          .toBeAbsent()
          .expect(HtmlLocator.role("link", { name: "Recover by phone" }))
          .toBeAbsent()
          .fire(Locator.attr("name", "phoneNumber"), "input", {
            value: "2025550100"
          })
          .fire(form, "submit", submit)
          .resolve(
            SignInPhoneNumber,
            SignInPhoneNumberOutcome.cases.VerificationRequired.make({})
          )
          .expect(button("Sign In"))
          .toExist()
          .fire(form, "submit", submit)
          .resolve(
            SignInPhoneNumber,
            SignInPhoneNumberOutcome.cases.Rejected.make({
              reason: "credentials"
            })
          )
          .expect(button("Sign In"))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(form, "submit", submit)
          .keepPending(SignInPhoneNumber)
          .fire(form, "submit", submit)
          .expectExact(command)
          .resolve(
            SignInPhoneNumber,
            SignInPhoneNumberOutcome.cases.ChallengeRequired.make({
              methods: ["otp"]
            })
          )
        scene.emitted(
          PhoneNumberSignInEvent.ChallengeRequired({ methods: ["otp"] })
        )
      })
    )
  ))
