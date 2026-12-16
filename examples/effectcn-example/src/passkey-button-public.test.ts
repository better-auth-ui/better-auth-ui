import type { AuthView } from "@better-auth-ui/core"
import { AuthSettings, passkeyPlugin } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { afterEach, expect, it, vi } from "vitest"
import { PasskeyButton } from "./components/auth/passkey/passkey-button"

const transport = vi.fn<typeof fetch>()
const baseClient = createAuthClient({
  baseURL: "http://localhost:3100",
  fetchOptions: { customFetchImpl: transport }
})
const button = HtmlLocator.role("button", { name: "Continue with Device key" })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each([
  { view: undefined, enabled: true, autoFill: false },
  { view: "signIn", enabled: true, autoFill: true },
  { view: "magicLink", enabled: true, autoFill: false },
  { view: "signUp", enabled: true, autoFill: true },
  { view: undefined, enabled: false, autoFill: true },
  { view: undefined, enabled: true, autoFill: true, missing: true }
] satisfies {
  view: AuthView | undefined
  missing?: boolean
  enabled: boolean
  autoFill: boolean
}[])(
  "mounts with view=$view, enabled=$enabled, autoFill=$autoFill",
  async (scenario) => {
    const { view, enabled, autoFill } = scenario
    const missing = "missing" in scenario
    const available = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
    vi.stubGlobal("window", {
      PublicKeyCredential: { isConditionalMediationAvailable: available }
    })
    const data = { user: { id: "u" }, session: { id: "s", userId: "u" } }
    const passkey = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ data, error: null })
    const getSession = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ data, error: null })
    vi.stubGlobal("fetch", transport)
    const authClient = missing
      ? baseClient
      : createAuthClient({
          baseURL: "http://localhost:3100",
          fetchOptions: { customFetchImpl: transport },
          plugins: [
            {
              id: "synthetic-device",
              getActions: () => ({ signIn: { passkey }, getSession })
            }
          ]
        })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(PasskeyButton, view ? { view } : {})
          const visible = !missing && enabled && view !== "signUp"
          if (visible) {
            yield* play.expect(button).toExist()
            if (!autoFill) yield* play.click(button)
          } else {
            yield* play.expect(HtmlLocator.role("button")).toBeAbsent()
          }
          expect(available).toHaveBeenCalledTimes(visible && autoFill ? 1 : 0)
          expect(transport).not.toHaveBeenCalled()
          expect(play.root.emitted).toStrictEqual(
            visible ? [{ _tag: "SignedIn" }] : []
          )
          expect(passkey).toHaveBeenCalledTimes(visible ? 1 : 0)
          expect(getSession).toHaveBeenCalledTimes(visible ? 1 : 0)
          if (!visible) return
          expect(passkey).toHaveBeenCalledWith(
            expect.objectContaining({ autoFill })
          )

          expect(getSession).toHaveBeenCalledWith(
            expect.objectContaining({
              query: { disableCookieCache: true, disableRefresh: true }
            })
          )
        })
      ).pipe(
        Effect.provide(
          Layer.merge(
            TestHost.layer(),
            AuthSettings.layer({
              authClient,
              plugins: enabled
                ? [
                    passkeyPlugin({
                      autoFill,
                      localization: { passkey: "Device key" }
                    })
                  ]
                : []
            })
          )
        )
      )
    )
  }
)
