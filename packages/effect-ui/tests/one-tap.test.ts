import type { OneTapAuthClient } from "@better-auth-ui/core/plugins/one-tap"
import { createFetch } from "@better-fetch/fetch"
import { createAuthClient } from "better-auth/client"
import { oneTapClient } from "better-auth/client/plugins"
import { Effect, Option } from "effect"
import { describe, expect, expectTypeOf, it, vi } from "vitest"
import {
  AuthSettings,
  oneTapPlugin,
  promptOneTap,
  readOneTapOptions,
  type OneTapClient
} from "../src/index"

function fixture() {
  const oneTap = vi.fn<OneTapClient["oneTap"]>().mockResolvedValue(undefined)
  const controller = new AbortController()
  const config = {
    options: oneTapPlugin(),
    signal: controller.signal,
    view: "signIn" as const,
    onSuccess: vi.fn<() => void>(),
    onTwoFactor: vi.fn<(methods: readonly string[]) => void>()
  }
  return { client: { oneTap }, controller, config }
}

describe("One Tap", () => {
  it("is absent unless registered and defaults to sign-in only", async () => {
    const { client, config } = fixture()
    expect(Option.isNone(readOneTapOptions({ plugins: [] }))).toBe(true)
    expectTypeOf<OneTapAuthClient>().toExtend<OneTapClient>()
    const configured = Effect.runSync(
      AuthSettings.pipe(
        Effect.map(readOneTapOptions),
        Effect.provide(
          AuthSettings.layer({
            authClient: createAuthClient(),
            plugins: [config.options]
          })
        )
      )
    )
    expect(Option.getOrThrow(configured).promptViews).toStrictEqual(["signIn"])
    await promptOneTap(client, { ...config, view: "signUp" })
    expect(client.oneTap).not.toHaveBeenCalled()
    await promptOneTap(client, config)
    expect(client.oneTap.mock.calls[0]?.[0].context).toBe("signin")
    expect(config.onSuccess).not.toHaveBeenCalled()
  })

  it("forwards sign-up options and notifications; only fetch success continues", async () => {
    const { client, config } = fixture()
    const notify = vi.fn<(notification?: unknown) => void>()
    const options = oneTapPlugin({
      views: ["signUp"],
      autoSelect: true,
      cancelOnTapOutside: false,
      onPromptNotification: notify
    })
    await promptOneTap(client, { ...config, options, view: "signUp" })
    const [action] = Option.getOrThrow(
      Option.fromNullishOr(client.oneTap.mock.calls[0])
    )
    expect(action).toMatchObject({
      context: "signup",
      autoSelect: true,
      cancelOnTapOutside: false,
      fetchOptions: { throw: true }
    })
    action.onPromptNotification?.("skipped")
    expect(notify).toHaveBeenCalledWith("skipped")
    expect(config.onSuccess).not.toHaveBeenCalled()
    await action.fetchOptions.onSuccess({ data: {} })
    expect(config.onSuccess).toHaveBeenCalledTimes(1)
    expect(config.onTwoFactor).not.toHaveBeenCalled()
  })

  it("routes a configured challenge instead of refreshing the session", async () => {
    const { client, config } = fixture()
    await promptOneTap(client, config)
    const [action] = Option.getOrThrow(
      Option.fromNullishOr(client.oneTap.mock.calls[0])
    )
    await action.fetchOptions.onSuccess({
      data: {
        twoFactorRedirect: true,
        twoFactorMethods: ["otp", "other", "otp"]
      }
    })
    expect(config.onTwoFactor).toHaveBeenCalledWith(["otp"])
    expect(config.onSuccess).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "handles the installed client's HTTP failure after prompt settlement (disposed: %s)",
    async (disposed) => {
      const { config, controller } = fixture()
      const onError = vi.fn<(error: unknown) => void>()
      const notify = vi.fn<(notice?: unknown) => void>()
      const initialized =
        Promise.withResolvers<(response: object) => Promise<void>>()
      const error = { code: "EMAIL_NOT_VERIFIED", message: "Verify first" }
      const transport = vi
        .fn<() => Promise<Response>>()
        .mockResolvedValue(Response.json(error, { status: 403 }))
      const provider = {
        initialize({
          callback
        }: {
          callback: (response: object) => Promise<void>
        }) {
          initialized.resolve(callback)
        },
        prompt(deliver: (notice: object) => void) {
          if (disposed) controller.abort()
          deliver({
            isSkippedMoment: () => true,
            getSkippedReason: () => "user_cancel"
          })
        }
      }
      const client = oneTapClient({ clientId: "fixture" }).getActions(
        createFetch({
          baseURL: "http://localhost",
          customFetchImpl: transport
        }),
        { atoms: {}, notify: vi.fn<() => void>(), listen: vi.fn<() => void>() },
        undefined
      )
      // Only the isolated test provider exists: no document loader or external transport.
      vi.stubGlobal("window", {
        document: {},
        googleScriptInitialized: true,
        google: { accounts: { id: provider } }
      })
      try {
        await promptOneTap(client, {
          ...config,
          options: oneTapPlugin({ onPromptNotification: notify }),
          onError
        })
        expect(onError).not.toHaveBeenCalled()
        expect(notify).toHaveBeenCalledTimes(disposed ? 0 : 1)
        const deliver = await initialized.promise
        await deliver({})
        expect(transport).toHaveBeenCalledTimes(1)
        const expectedError = expect.objectContaining(error)
        expect(onError.mock.calls).toStrictEqual(
          disposed ? [] : [[expectedError]]
        )
        expect(config.onSuccess).not.toHaveBeenCalled()
        expect(config.onTwoFactor).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllGlobals()
      }
    }
  )

  it("delivers a fetch error and ensuing action rejection only once", async () => {
    const { config, client } = fixture()
    const onError = vi.fn<(error: unknown) => void>()
    client.oneTap.mockImplementation(({ fetchOptions }) => {
      fetchOptions.onError?.({ error: "first" })
      return Promise.reject(new Error("second"))
    })
    await promptOneTap(client, { ...config, onError })
    expect(onError.mock.calls).toStrictEqual([["first"]])
  })

  it("preserves rejected actions for consumers without an error handler", async () => {
    const { config, client } = fixture()
    const failure = new Error("unavailable")
    client.oneTap.mockRejectedValue(failure)
    await expect(promptOneTap(client, config)).rejects.toBe(failure)
  })

  it("ignores stale fetch success after unmount", async () => {
    const { client, config, controller } = fixture()
    await promptOneTap(client, config)
    controller.abort()
    const [action] = Option.getOrThrow(
      Option.fromNullishOr(client.oneTap.mock.calls[0])
    )
    await action.fetchOptions.onSuccess({ data: {} })
    expect(config.onSuccess).not.toHaveBeenCalled()
  })
})
