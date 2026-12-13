import {
  AuthSettings,
  RequestEntryEmailOtp,
  RequestPasswordReset,
  RequestPasswordResetOtp,
  ResetPasswordOtp,
  SignInEmailOtp,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  SignUpOutcome,
  VerifySignUpEmailOtp,
  requestEntryEmailOtpLayer,
  requestPasswordResetLayer,
  requestPasswordResetOtpLayer,
  resetPasswordOtpLayer,
  signInEmailOtpLayer,
  signUpWithEmailLayer,
  verifySignUpEmailOtpLayer,
  withCaptcha
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Effect, Layer, Redacted } from "effect"
import { expect, it } from "vitest"

it("preserves request options and resets a spent challenge on transport failure", async () => {
  const params = {
    fetchOptions: {
      headers: new Headers({ "x-custom": "kept" }),
      body: { custom: true }
    }
  }
  let resets = 0
  const take = () => ({
    response: Redacted.make("fixture"),
    reset: () => {
      resets++
    }
  })
  await expect(
    withCaptcha(take, params, (input) => {
      const headers = new Headers(input.fetchOptions.headers)
      expect(headers.get("x-custom")).toBe("kept")
      expect(headers.has("x-captcha-response")).toBe(true)
      expect(input.fetchOptions.body).toStrictEqual({ custom: true })
      return Promise.reject(new Error("transport"))
    })
  ).rejects.toThrow("transport")
  expect(resets).toBe(1)
  expect(params.fetchOptions.headers.has("x-captcha-response")).toBe(false)
})

it.each([true, false])(
  "protects writes independently of session reads (enabled: %s)",
  async (enabled) => {
    const user = {
      id: "local",
      email: "synthetic@example.test",
      emailVerified: true
    }
    const session = { id: "local", userId: user.id, token: "local" }
    const calls: string[] = []
    let resets = 0
    let fresh = false
    const take = () => {
      if (!fresh) return undefined
      fresh = false
      return {
        response: Redacted.make(`fixture-${resets}`),
        reset: () => {
          resets++
        }
      }
    }
    const client = createAuthClient({
      baseURL: "http://127.0.0.1:9",
      plugins: [emailOTPClient()],
      fetchOptions: {
        headers: { "x-custom": "kept" },
        customFetchImpl: async (input, init) => {
          const request = new Request(input, init)
          const path = new URL(request.url).pathname.replace("/api/auth/", "")
          const read = path === "get-session"
          const expected = enabled && !read ? `fixture-${resets}` : null
          const valid =
            request.headers.get("x-captcha-response") === expected &&
            request.headers.get("x-custom") === "kept"
          calls.push(valid ? path : "incorrect headers")
          if (read)
            return Response.json(
              calls.includes("email-otp/verify-email") ||
                calls.includes("sign-in/email-otp") ||
                calls.includes("sign-up/email")
                ? { user, session }
                : null
            )
          const body = await request.text()
          if (path === "sign-up/email" && body.includes("Operations"))
            calls.push("department")
          if (!body.includes(user.email)) throw new Error("missing email")
          return Response.json({
            success: true,
            status: true,
            user,
            token: session.token
          })
        }
      }
    })
    const protect = enabled ? take : undefined
    const layer = Layer.mergeAll(
      requestEntryEmailOtpLayer(client, protect),
      signInEmailOtpLayer(client, protect),
      verifySignUpEmailOtpLayer(client, protect),
      requestPasswordResetLayer(client, { redirectTo: "/reset" }, protect),
      requestPasswordResetOtpLayer(client, protect),
      resetPasswordOtpLayer(client, protect),
      signUpWithEmailLayer(client, protect),
      (enabled
        ? SignUpWithEmailDetailed.layerWithCaptcha(take)
        : SignUpWithEmailDetailed.layerWithAdditionalFields
      ).pipe(
        Layer.provide(
          AuthSettings.layer({
            authClient: client,
            additionalFields: [
              {
                name: "department",
                type: "string",
                label: "Department",
                signUp: true
              }
            ]
          })
        )
      )
    )
    const email = Redacted.make(user.email)
    const code = Redacted.make("123456")
    const password = Redacted.make("synthetic-password")
    await Effect.gen(function* () {
      fresh = true
      expect(yield* RequestPasswordReset.make({ email }).effect).toBe(
        "acknowledged"
      )
      fresh = true
      expect(yield* RequestPasswordResetOtp.make({ email }).effect).toBe(
        "acknowledged"
      )
      fresh = true
      expect(
        yield* ResetPasswordOtp.make({ email, code, password }).effect
      ).toBe("reset")
      fresh = true
      expect(
        yield* RequestEntryEmailOtp.make({
          email,
          purpose: "email-verification"
        }).effect
      ).toBe("acknowledged")
      fresh = true
      expect(yield* VerifySignUpEmailOtp.make({ email, code }).effect).toBe(
        "verified"
      )
      fresh = true
      expect(
        yield* RequestEntryEmailOtp.make({ email, purpose: "sign-in" }).effect
      ).toBe("acknowledged")
      const staleAttempt = enabled
        ? yield* SignInEmailOtp.make({ email, code }).effect
        : undefined
      expect(staleAttempt).toBe(enabled ? "unconfirmed" : undefined)
      fresh = true
      expect(yield* SignInEmailOtp.make({ email, code }).effect).toBe(
        "signedIn"
      )
      fresh = true
      const registration = yield* SignUpWithEmail.make({
        email,
        name: Redacted.make("Example"),
        password
      }).effect
      expect(registration).toStrictEqual(SignUpOutcome.cases.Accepted.make({}))
      fresh = true
      const detailed = yield* SignUpWithEmailDetailed.make({
        email,
        name: Redacted.make("Example"),
        password,
        additionalFields: Redacted.make({ department: "Operations" })
      }).effect
      expect(detailed).toStrictEqual(SignUpOutcome.cases.Accepted.make({}))
    }).pipe(Effect.provide(layer), Effect.runPromise)
    expect(calls).toStrictEqual([
      "request-password-reset",
      "email-otp/request-password-reset",
      "email-otp/reset-password",
      "get-session",
      "email-otp/send-verification-otp",
      "get-session",
      "email-otp/verify-email",
      "email-otp/send-verification-otp",
      "sign-in/email-otp",
      "get-session",
      "sign-up/email",
      "get-session",
      "sign-up/email",
      "department",
      "get-session"
    ])
    expect(resets).toBe(enabled ? 9 : 0)
  }
)
