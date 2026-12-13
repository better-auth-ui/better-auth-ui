import {
  AuthSettings,
  SignInEmail,
  SignInUsername,
  RequestMagicLink,
  magicLinkPlugin
} from "@better-auth-ui/effect-ui"
import { lastLoginMethodPlugin } from "./components/auth/last-login-method-plugin"
import { LastUsedBadge } from "./components/auth/last-used-badge"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option } from "effect"
import { HtmlPlay, HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { it, vi, expect } from "vitest"
import { signInFromSettings } from "./components/auth/sign-in"
import { magicLinkFromSettings } from "./components/auth/magic-link/magic-link"

const badge = Locator.attr("data-slot", "last-used-badge")
function fixture(method: string | null, enabled = true) {
  const social = vi
    .fn<() => Promise<unknown>>()
    .mockResolvedValue({ data: { redirect: false } })
  const getLastUsedLoginMethod = vi.fn<() => string | null>(() => method)
  const authClient = new Proxy(
    createAuthClient({ baseURL: "http://127.0.0.1:9" }),
    {
      get(target, key): unknown {
        if (key === "signIn") return { social }
        if (key === "getLastUsedLoginMethod") return getLastUsedLoginMethod
        return Reflect.get(target, key)
      }
    }
  )
  const layer = Layer.mergeAll(
    TestHost.layer(),
    AuthSettings.layer({
      authClient,
      plugins: [
        magicLinkPlugin(),
        ...(enabled
          ? [
              lastLoginMethodPlugin({
                localization: {
                  lastUsed: "Previously used",
                  lastUsedShort: "Previous"
                }
              })
            ]
          : [])
      ]
    }),
    SignInEmail.toLayer(() => Effect.die("unexpected submission")),
    SignInUsername.toLayer(() => Effect.die("unexpected submission")),
    RequestMagicLink.toLayer(() => Effect.die("unexpected link"))
  )
  return { layer, getLastUsedLoginMethod, social }
}

it.each(["email", "username", null, "other"])(
  "matches %s against an email-only identifier",
  (method) => {
    const { layer, getLastUsedLoginMethod } = fixture(method)
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
      yield* play.type(
        HtmlLocator.label("Email", { exact: true }),
        "user@example.test"
      )
      expect(getLastUsedLoginMethod).toHaveBeenCalledTimes(1)
      if (method === "email") yield* play.expect(badge).toHaveText("Previous")
      else yield* play.expect(badge).toBeAbsent()
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)

it.each([false, true])(
  "uses localized custom labels (compact: %s)",
  (compact) => {
    const { layer, getLastUsedLoginMethod } = fixture("magic-link")
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(LastUsedBadge, {
        method: ["email", "magic-link"],
        compact
      })
      yield* play
        .expect(badge)
        .toHaveText(compact ? "Previous" : "Previously used")
      expect(getLastUsedLoginMethod).toHaveBeenCalledTimes(1)
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)

it("does not call a fallback API route when the client plugin is missing", () => {
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValue(new Error("unexpected endpoint"))
  const authClient = createAuthClient({
    baseURL: "http://127.0.0.1:9",
    fetchOptions: { customFetchImpl: request }
  })
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(LastUsedBadge, { method: "email" })
    yield* play.expect(badge).toBeAbsent()
    expect(request).not.toHaveBeenCalled()
  }).pipe(
    Effect.provide(
      AuthSettings.layer({ authClient, plugins: [lastLoginMethodPlugin()] })
    ),
    Effect.provide(TestHost.layer()),
    Effect.scoped,
    Effect.runPromise
  )
})

it("does not read a method without registration", () => {
  const { layer, getLastUsedLoginMethod } = fixture("email", false)
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
    yield* play.expect(badge).toBeAbsent()
    expect(getLastUsedLoginMethod).not.toHaveBeenCalled()
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it("matches the actual social provider ID rather than its label", () => {
  const { layer, social } = fixture("custom")
  return Effect.gen(function* () {
    const view = Option.getOrThrow(yield* magicLinkFromSettings)
    const play = yield* HtmlPlay.make(view, {
      socialProviders: [
        { id: "custom", name: "Local" },
        { id: "github", name: "custom" }
      ]
    })
    yield* play
      .expect(HtmlLocator.role("button", { name: "Continue with Local" }))
      .toHaveText("LContinue with LocalPrevious")
    yield* play
      .expect(HtmlLocator.role("button", { name: "Continue with custom" }))
      .toHaveText("Continue with custom")
    yield* play.click(
      HtmlLocator.role("button", { name: "Continue with Local" })
    )
    expect(social).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider: "custom" })
    )
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})
