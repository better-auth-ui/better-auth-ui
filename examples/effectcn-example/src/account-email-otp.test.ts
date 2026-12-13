import {
  AuthSettings,
  accountSettingsLayer,
  emailOtpPlugin,
  ReadAccountSettings,
  RequestCurrentAddressOtp,
  RequestNewAddressOtp,
  ConfirmNewAddressOtp
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { accountEmailOtpProviderLayer } from "./account-email-otp-adapter"
import { it, expect, vi } from "vitest"
import { AccountSettings } from "./components/auth/settings/account-settings"
import { accountEmailSettingsFromSettings } from "./mount-account-settings"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
it("routes requests through the account facade and never interprets its confirmation alone as a change", async () => {
  const old = "old@example.test"
  const fresh =
    "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
  const next = Redacted.make("next@example.test")
  const code = Redacted.make("012345")
  const paths: string[] = []
  let oldPurpose: unknown
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input, init) => {
      const url = new URL(
        input instanceof globalThis.Request ? input.url : String(input),
        "http://127.0.0.1:9"
      )
      paths.push(url.pathname + url.search)
      if (url.pathname.endsWith("/get-session"))
        return Promise.resolve(
          Response.json({
            session: { id: "s", userId: "u" },
            user: { id: "u", email: old, emailVerified: true }
          })
        )
      if (url.pathname.endsWith("/send-verification-otp")) {
        if (typeof init?.body !== "string")
          throw new TypeError("Missing request body")
        const body: unknown = JSON.parse(init.body)
        oldPurpose =
          body && typeof body === "object" && "type" in body && body.type
        return Promise.resolve(Response.json({ success: true }))
      }
      expect(init).toMatchObject({
        method: "POST",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        credentials: "same-origin"
      })
      return Promise.resolve(Response.json({ confirmed: true }))
    })
  try {
    const layer = accountEmailOtpProviderLayer()
    expect(
      await Effect.runPromise(
        RequestCurrentAddressOtp.make().effect.pipe(Effect.provide(layer))
      )
    ).toBe("acknowledged")
    expect(oldPurpose).toBe("email-verification")
    expect(
      await Effect.runPromise(
        RequestNewAddressOtp.make({
          newEmail: next,
          currentCode: code
        }).effect.pipe(Effect.provide(layer))
      )
    ).toBe("acknowledged")
    expect(
      await Effect.runPromise(
        ConfirmNewAddressOtp.make({
          newEmail: next,
          newCode: code
        }).effect.pipe(Effect.provide(layer))
      )
    ).toBe("unconfirmed")
    expect(paths).toStrictEqual([
      fresh,
      "/api/auth/email-otp/send-verification-otp",
      fresh,
      "/api/auth/account-settings/email/request",
      fresh,
      "/api/auth/account-settings/email/confirm",
      fresh
    ])
  } finally {
    mock.mockRestore()
  }
})

it.each(["absent", "disabled", "one", "both"] as const)(
  "mounts only the configured email form, independently of passwordless sign-in: %s",
  (mode) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const page = yield* accountEmailSettingsFromSettings()
          expect(page === AccountSettings).toBe(
            mode === "absent" || mode === "disabled"
          )
          const play = yield* HtmlPlay.make(page, { theme: "system" }).pipe(
            Effect.provide(
              Layer.mergeAll(
                TestHost.layer(),
                accountSettingsLayer(),
                ReadAccountSettings.toLayer(() =>
                  Effect.succeed({ _tag: "Unavailable" })
                )
              )
            )
          )
          const forms = play.root.all(
            HtmlLocator.role("form", { name: "Change email" })
          )
          expect(forms).toHaveLength(1)
          if (mode === "one" || mode === "both")
            yield* play
              .expect(HtmlLocator.role("button", { name: "Continue" }))
              .toExist()
        })
      ).pipe(
        Effect.provide(
          AuthSettings.layer({
            authClient,
            plugins:
              mode === "absent"
                ? []
                : [
                    emailOtpPlugin({
                      changeEmail: mode !== "disabled",
                      signIn: false,
                      verifyCurrentEmail: mode === "both"
                    })
                  ]
          })
        )
      )
    )
)
