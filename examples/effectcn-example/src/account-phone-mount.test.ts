import { AccountSettings as Legacy } from "./components/auth/settings/account-settings"
import { accountSettingsFromSettings } from "./mount-account-settings"
import {
  AuthSettings,
  accountSettingsLayer,
  phoneNumberPlugin,
  ReadAccountPhone,
  ReadAccountSettings,
  RemoveAccountPhone,
  SendAccountPhoneOtp,
  VerifyAccountPhone
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
it.each(["absent", "disabled", "enabled"] as const)(
  "mounts only configured phone cards without delaying account siblings (%s)",
  (mode) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          let reads = 0
          const page = yield* accountSettingsFromSettings
          expect(page === Legacy).toBe(mode !== "enabled")
          const play = yield* HtmlPlay.make(page, {
            theme: "system",
            accountHref: "/settings/account"
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                TestHost.layer(),
                accountSettingsLayer(),
                ReadAccountSettings.toLayer(() =>
                  Effect.succeed({ _tag: "Unavailable" })
                ),
                ReadAccountPhone.toLayer(() =>
                  Effect.sync(() => {
                    reads++
                  }).pipe(Effect.andThen(Effect.never))
                ),
                RemoveAccountPhone.toLayer(() =>
                  Effect.die("unexpected removal")
                ),
                VerifyAccountPhone.toLayer(() =>
                  Effect.die("unexpected verification")
                ),
                SendAccountPhoneOtp.toLayer(() => Effect.die("unexpected send"))
              )
            )
          )
          const headings = play.root
            .all(HtmlLocator.role("heading"))
            .map((node) => Locator.textOf(node))
          expect(headings).toStrictEqual([
            "User profile",
            "Change email",
            ...(mode === "enabled" ? ["Change phone number"] : []),
            "Appearance",
            "Manage accounts"
          ])
          expect(reads).toBe(mode === "enabled" ? 1 : 0)
          yield* play
            .expect(HtmlLocator.role("radio", { name: "Dark" }))
            .toExist()
        }).pipe(
          Effect.provide(
            AuthSettings.layer({
              authClient,
              plugins:
                mode === "absent"
                  ? []
                  : [
                      phoneNumberPlugin({
                        changePhoneNumber: mode === "enabled"
                      })
                    ]
            })
          )
        )
      )
    )
)
