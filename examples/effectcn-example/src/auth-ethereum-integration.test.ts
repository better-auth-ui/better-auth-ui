import {
  AuthSettings,
  emailOtpPlugin,
  magicLinkPlugin,
  phoneNumberPlugin,
  usernamePlugin,
  SignInEmail,
  SignInUsername,
  RequestMagicLink,
  RequestEntryEmailOtp,
  SignInEmailOtp,
  SignInPhoneNumber,
  SendPhoneNumberOtp,
  VerifyPhoneNumberOtp
} from "@better-auth-ui/effect-ui"
import { siwePlugin } from "@better-auth-ui/core/plugins/siwe"
import { createAuthClient } from "better-auth/client"
import { siweClient } from "better-auth/client/plugins"
import { Effect, Layer, Option } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, expect, it, vi } from "vitest"
import { signInFromSettings } from "./components/auth/sign-in"
import { magicLinkFromSettings } from "./components/auth/magic-link/magic-link"
import { emailOtpFromSettings } from "./components/auth/email-otp/email-otp"
import { phoneNumberSignInFromSettings } from "./components/auth/phone-number/phone-number-sign-in"

import { securityFromSettings } from "./mount-security-settings"
import { apiKeyPlugin } from "./components/auth/api-key-plugin"
import { personalApiKeysPath } from "./components/auth/personal-api-keys/contract"
import { securityViewLayer } from "./components/auth/settings/security-live-layer"
import { signUpWithEmailFromSettings } from "./components/auth/sign-up"

const walletOptions = {
  connector: {
    id: "fixture",
    label: "Fixture",
    connect: () => Promise.resolve({ address: "0xabc", chainId: 1 }),
    signMessage: () => Promise.resolve("fixture")
  },
  domain: "localhost",
  uri: "http://localhost",
  email: "none"
} as const
const plugin = siwePlugin(walletOptions)
const button = HtmlLocator.role("button", {
  name: plugin.localization.continueWithEthereum
})
const keys = apiKeyPlugin({
  localization: { noApiKeys: "No personal keys configured" }
})
const managedWallet = siwePlugin({
  ...walletOptions,
  walletManager: {
    list: () => Promise.resolve([]),
    createLinkChallenge: () => Promise.resolve({ message: "local" }),
    link: () => Promise.resolve(),
    setPrimary: () => Promise.resolve(),
    unlink: () => Promise.resolve()
  }
})
const walletModes = [
  { mode: "absent", wallets: [] },
  { mode: "sign-in only", wallets: [plugin] },
  { mode: "manager", wallets: [managedWallet] }
]
describe.each([false, true])("security (API Key: %s)", (withKeys) => {
  it.each(walletModes)(
    "composes registered cards (SIWE: $mode)",
    ({ mode, wallets }) =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            let keyReads = 0
            yield* Effect.acquireRelease(
              Effect.sync(() => {
                vi.stubGlobal("window", {
                  location: { hostname: "example.test" }
                })
                vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
                  const path = new URL(
                    input instanceof Request ? input.url : String(input),
                    "http://example.test"
                  ).pathname
                  if (path === personalApiKeysPath) {
                    keyReads++
                    return Promise.resolve(
                      Response.json({ rows: [], hasNext: false })
                    )
                  }
                  return Promise.resolve(new Response(null, { status: 404 }))
                })
              }),
              () => Effect.sync(() => vi.unstubAllGlobals())
            )
            const page = yield* securityFromSettings(Option.none())
            const play = yield* HtmlPlay.make(page, {
              emailAndPassword: { enabled: false }
            })
            const createKey = HtmlLocator.role("button", {
              name: keys.localization.createApiKey
            })
            yield* play
              .expect(
                HtmlLocator.role("heading", { name: keys.localization.apiKeys })
              )
              .toHaveCount(Number(withKeys))
            yield* play.expect(createKey).toHaveCount(Number(withKeys))
            yield* play
              .expect(
                Locator.text(keys.localization.noApiKeys, { exact: true })
              )
              .toHaveCount(Number(withKeys))
            expect(keyReads).toBe(Number(withKeys))
            yield* play
              .expect(
                HtmlLocator.role("button", {
                  name: plugin.localization.connectWallet
                })
              )
              .toHaveCount(mode === "manager" ? 1 : 0)
            const registration = yield* signUpWithEmailFromSettings
            if (registration.mode !== "legacy")
              throw new Error("Unexpected detailed registration")
            const signUpScene = yield* HtmlScene.make(
              registration.component,
              {}
            )
            signUpScene.expect(button).toBeAbsent()
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                TestHost.layer(),
                securityViewLayer(),
                AuthSettings.layer({
                  emailAndPassword: { strengthMeter: false },
                  authClient: createAuthClient({ baseURL: "http://localhost" }),
                  plugins: [...wallets, ...(withKeys ? [keys] : [])]
                })
              )
            )
          )
        )
      )
  )
})

const unexpected = () => Effect.die("Unexpected credential command")

describe.each([
  "password",
  "username",
  "magic-link",
  "email-code",
  "phone-code",
  "phone-password"
])("%s", (variant) => {
  it.each([false, true])("respects SIWE registration: %s", (enabled) => {
    const paths: string[] = []
    const authClient = createAuthClient({
      baseURL: "http://localhost",
      plugins: [siweClient()],
      fetchOptions: {
        customFetchImpl: (input) => {
          const path = new URL(input instanceof Request ? input.url : input)
            .pathname
          paths.push(path)
          if (path.endsWith("/nonce"))
            return Promise.resolve(Response.json({ nonce: "fixture" }))
          if (path.endsWith("/verify"))
            return Promise.resolve(
              Response.json({
                success: true,
                token: "local",
                user: { id: "user", walletAddress: "0xabc", chainId: 1 }
              })
            )
          if (path.endsWith("/get-session"))
            return Promise.resolve(
              Response.json({
                session: { token: "local", userId: "user" },
                user: { id: "user" }
              })
            )
          throw new Error("Unexpected fixture endpoint")
        }
      }
    })
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play =
            variant === "magic-link"
              ? yield* HtmlPlay.make(
                  Option.getOrThrow(yield* magicLinkFromSettings),
                  {}
                )
              : variant === "email-code"
                ? yield* HtmlPlay.make(
                    Option.getOrThrow(yield* emailOtpFromSettings),
                    {}
                  )
                : variant.startsWith("phone-")
                  ? yield* HtmlPlay.make(
                      Option.getOrThrow(yield* phoneNumberSignInFromSettings),
                      {}
                    )
                  : yield* HtmlPlay.make(yield* signInFromSettings, {})
          yield* play
            .expect(HtmlLocator.role("form", { name: "Sign In" }))
            .toExist()
          if (enabled) yield* play.click(button)
          else yield* play.expect(button).toBeAbsent()
          expect(paths).toStrictEqual(
            enabled
              ? [
                  "/api/auth/siwe/nonce",
                  "/api/auth/siwe/verify",
                  "/api/auth/get-session"
                ]
              : []
          )
          expect(play.root.emitted).toStrictEqual(
            enabled ? [{ _tag: "SignedIn" }] : []
          )
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              TestHost.layer(),
              AuthSettings.layer({
                authClient,
                plugins: [
                  magicLinkPlugin(),
                  emailOtpPlugin({ signIn: true }),
                  phoneNumberPlugin({
                    signIn: variant !== "phone-password",
                    passwordSignIn: true
                  }),
                  ...(variant === "username" ? [usernamePlugin()] : []),
                  ...(enabled ? [plugin] : [])
                ]
              }),
              SignInEmail.toLayer(unexpected),
              SignInUsername.toLayer(unexpected),
              RequestMagicLink.toLayer(unexpected),
              RequestEntryEmailOtp.toLayer(unexpected),
              SignInEmailOtp.toLayer(unexpected),
              SignInPhoneNumber.toLayer(unexpected),
              SendPhoneNumberOtp.toLayer(unexpected),
              VerifyPhoneNumberOtp.toLayer(unexpected)
            )
          )
        )
      )
    )
  })
})
