import {
  passkeyPlugin,
  SignInPasskey,
  usernamePlugin,
  AuthSettings,
  SignInEmail,
  SignInUsername,
  RequestMagicLink
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Layer } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it, vi } from "vitest"
import {
  PasskeyButtonRuntime as PasskeyButton,
  ProbeConditionalMediation
} from "./components/auth/passkey/button-runtime"
import { signInFromSettings } from "./components/auth/sign-in-with-username"
import { magicLinkFromSettings } from "./components/auth/magic-link/magic-link"
import { magicLinkPlugin } from "./components/auth/magic-link-plugin"
import {
  ManagePasskey,
  Operation
} from "./components/auth/security-passkeys/client"

const unexpectedRequest = () => Promise.reject(new Error("Unexpected request"))
const defaultActions = { signIn: { passkey: unexpectedRequest } }
const fixtureClient = (actions: Record<string, unknown> = defaultActions) =>
  createAuthClient({
    baseURL: "http://localhost:3100",
    fetchOptions: { customFetchImpl: unexpectedRequest },
    plugins: [{ id: "synthetic-device", getActions: () => actions }]
  })
const settings = (autoFill: boolean, authClient = fixtureClient()) =>
  AuthSettings.layer({
    authClient,
    plugins: [
      passkeyPlugin({ autoFill, localization: { passkey: "Device key" } }),
      magicLinkPlugin()
    ]
  })
const button = HtmlLocator.role("button", { name: "Continue with Device key" })

it.each([true, false])(
  "adds only the configured autocomplete tokens (%s)",
  (autoFill) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlPlay.make(yield* signInFromSettings, {})
          expect(scene.root.emitted).toStrictEqual([])
          yield* scene.expect(button).toExist()
          yield* scene
            .expect(Locator.attr("name", "email"))
            .toHaveAttribute(
              "autocomplete",
              autoFill ? "email webauthn" : "email"
            )
          yield* scene
            .expect(Locator.attr("name", "password"))
            .toHaveAttribute(
              "autocomplete",
              autoFill ? "current-password webauthn" : "current-password"
            )
        })
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            settings(autoFill),
            TestHost.layer(),
            SignInEmail.toLayer(() => Effect.die("unexpected")),
            SignInUsername.toLayer(() => Effect.die("unexpected"))
          )
        )
      )
    )
)

it.each(["Cancelled", "Unavailable", "SignedIn"] as const)(
  "only emits successful Magic Link alternative: %s",
  (outcome) => {
    const data = {
      user: { id: "owner" },
      session: { id: "session", userId: "owner" }
    }
    const passkey = vi.fn<() => Promise<unknown>>().mockResolvedValue({
      data,
      error:
        outcome === "SignedIn"
          ? null
          : {
              code: outcome === "Cancelled" ? "AUTH_CANCELLED" : "FAILED"
            }
    })
    const getSession = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ data, error: null })
    const authClient = fixtureClient({ signIn: { passkey }, getSession })
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlPlay.make(
            Option.getOrThrow(yield* magicLinkFromSettings),
            {}
          )
          yield* scene.expect(button).toExist()
          yield* scene.click(button)
          expect(passkey).toHaveBeenCalledWith(
            expect.objectContaining({ autoFill: false })
          )
          expect(getSession).toHaveBeenCalledTimes(
            outcome === "SignedIn" ? 1 : 0
          )
          expect(scene.root.emitted).toStrictEqual(
            outcome === "SignedIn" ? [{ _tag: "SignedIn" }] : []
          )
        })
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            settings(false, authClient),
            TestHost.layer(),
            RequestMagicLink.toLayer(() => Effect.die("unexpected"))
          )
        )
      )
    )
  }
)

it.each([false, true])(
  "starts a conditional assertion only when supported: %s",
  (available) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(PasskeyButton, {
            autoFill: true,
            label: "Continue with Device key",
            error: "Unavailable",
            disabled: false
          })
          scene
            .expectExact(ProbeConditionalMediation.make())
            .resolve(ProbeConditionalMediation, available)
          if (available)
            scene
              .expectExact(SignInPasskey.make({ autoFill: true }))
              .resolve(SignInPasskey, "Cancelled")
          scene
            .expectExact()
            .fire(button, "click")
            .expectExact(SignInPasskey.make({ autoFill: false }))
            .resolve(SignInPasskey, "SignedIn")
          expect(scene.current.emitted).toHaveLength(1)
          scene.emitted({ _tag: "SignedIn" })
        })
      )
    )
)

it.each([true, false])(
  "preserves the username form with and without the passkey plugin: %s",
  (enabled) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlPlay.make(yield* signInFromSettings, {})
          yield* scene
            .expect(Locator.attr("name", "identifier"))
            .toHaveAttribute(
              "autocomplete",
              enabled ? "username webauthn" : "username"
            )
          expect(scene.root.emitted).toStrictEqual([])
          if (enabled) yield* scene.expect(button).toExist()
          else yield* scene.expect(button).toBeAbsent()
        })
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            AuthSettings.layer({
              authClient: fixtureClient(),
              plugins: [
                usernamePlugin(),
                ...(enabled
                  ? [passkeyPlugin({ localization: { passkey: "Device key" } })]
                  : [])
              ]
            }),
            TestHost.layer(),
            SignInEmail.toLayer(() => Effect.die("unexpected")),
            SignInUsername.toLayer(() => Effect.die("unexpected"))
          )
        )
      )
    )
)

it.each([undefined, "platform", "cross-platform"] as const)(
  "forwards only the configured creation attachment: %s",
  async (authenticatorAttachment) => {
    const addPasskey = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ data: { id: "new-key" }, error: null })
    const authClient = fixtureClient({ passkey: { addPasskey } })
    const operation = Operation.Add({
      name: "Key",
      ...(authenticatorAttachment && { authenticatorAttachment })
    })
    expect(
      await Effect.runPromise(
        ManagePasskey.make({ operation }).effect.pipe(
          Effect.provide(
            AuthSettings.layer({
              authClient,
              plugins: [
                passkeyPlugin({
                  ...(authenticatorAttachment && { authenticatorAttachment })
                })
              ]
            })
          )
        )
      )
    ).toBe("confirmed")
    expect(addPasskey).toHaveBeenCalledWith({
      name: "Key",
      fetchOptions: {
        signal: expect.any(AbortSignal),
        credentials: "same-origin",
        redirect: "error",
        jsonParser: expect.any(Function)
      },
      ...(authenticatorAttachment && { authenticatorAttachment })
    })
  }
)
