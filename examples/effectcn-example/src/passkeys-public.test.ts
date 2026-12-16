import { AuthSettings, passkeyPlugin } from "@better-auth-ui/effect-ui"
import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it, vi } from "vitest"
import { Passkeys } from "./components/auth/security-passkeys/passkeys"
import { SecuritySettings } from "./components/auth/settings/security/security-settings"
import { securityViewLayer } from "./components/auth/settings/security-live-layer"

const button = (name: string) => HtmlLocator.role("button", { name })
const heading = (name: string) => HtmlLocator.role("heading", { name })
const method = <A>(data: A) =>
  vi
    .fn<(input: unknown) => Promise<{ data: A; error: null }>>()
    .mockResolvedValue({ data, error: null })

function fixture(mode: "absent" | "default" | "custom") {
  const row = {
    id: "synthetic-key",
    name: "Test key",
    createdAt: "2026-01-01T00:00:00Z"
  }

  const passkey = {
    listUserPasskeys: method([row]),
    addPasskey: method({ id: "new" }),
    updatePasskey: method({ passkey: { ...row, name: "Renamed" } }),
    deletePasskey: method({ status: true })
  }
  const authClient = {
    ...createAuthClient({ baseURL: "https://example.test" }),
    passkey
  }
  const settings = AuthSettings.layer({
    authClient,
    plugins:
      mode === "absent"
        ? []
        : [
            passkeyPlugin(
              mode === "custom"
                ? {
                    authenticatorAttachment: "cross-platform",
                    localization: {
                      passkeys: "Device keys",
                      addPasskey: "Create device key"
                    }
                  }
                : {}
            )
          ]
  })
  return { passkey, layer: Layer.merge(TestHost.layer(), settings) }
}

it("omits the unregistered card without contacting the provider", () => {
  const { passkey, layer } = fixture("absent")
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Passkeys, {})
        yield* play.expect(Locator.tag("section")).toBeAbsent()
        expect(passkey.listUserPasskeys).not.toHaveBeenCalled()
        expect(passkey.addPasskey).not.toHaveBeenCalled()
        expect(passkey.updatePasskey).not.toHaveBeenCalled()
        expect(passkey.deletePasskey).not.toHaveBeenCalled()
      })
    ).pipe(Effect.provide(layer))
  )
})

it.each(["default", "custom"] as const)(
  "renders the public card and binds provider operations: %s",
  (mode) => {
    const { passkey, layer } = fixture(mode)
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const custom = mode === "custom"
          const play = yield* HtmlPlay.make(
            Passkeys,
            custom ? { className: "device-card" } : {}
          )

          yield* play
            .expect(heading(custom ? "Device keys" : "Passkeys"))
            .toExist()
          yield* play
            .expect(
              Locator.and(
                Locator.tag("section"),
                Locator.attr("aria-labelledby")
              )
            )
            .toHaveAttribute(
              "class",
              custom ? /grid gap-3 device-card/u : /grid gap-3/u
            )
          yield* play
            .expect(Locator.text("Test key", { exact: true }))
            .toExist()
          const submitName = (name: string) =>
            play.fire(Locator.tag("form"), "submit", {
              fields: { name },
              entries: [["name", name]]
            })
          yield* play.click(
            button(custom ? "Create device key" : "Add passkey")
          )
          yield* submitName(" New key ")
          expect(passkey.addPasskey).toHaveBeenCalledWith({
            name: "New key",
            ...(custom && { authenticatorAttachment: "cross-platform" }),
            fetchOptions: expect.objectContaining({
              signal: expect.any(AbortSignal)
            })
          })
          yield* play.click(button("Rename passkey"))
          yield* submitName("Renamed")
          expect(passkey.updatePasskey).toHaveBeenCalledWith(
            expect.objectContaining({ id: "synthetic-key", name: "Renamed" })
          )
          yield* play.click(button("Delete passkey Test key"))
          yield* play.submit(Locator.tag("form"))
          expect(passkey.deletePasskey).toHaveBeenCalledWith(
            expect.objectContaining({ id: "synthetic-key" })
          )
          expect(passkey.listUserPasskeys).toHaveBeenCalledTimes(4)
        })
      ).pipe(Effect.provide(layer))
    )
  }
)

it.each([
  [true, true],
  [true, false],
  [false, true]
] as const)(
  "uses transport only for a registered plugin (%s) with an installed client action (%s)",
  (registered, installed) => {
    const transport = vi.fn<typeof fetch>().mockImplementation(() => {
      const response = Response.json([])
      return Promise.resolve(response)
    })
    const authClient = createAuthClient({
      baseURL: "http://localhost:3100",
      plugins: installed ? [passkeyClient()] : [],
      fetchOptions: { customFetchImpl: transport }
    })
    const layer = Layer.mergeAll(
      TestHost.layer(),
      AuthSettings.layer({
        authClient,
        plugins: registered ? [passkeyPlugin()] : []
      }),
      securityViewLayer({
        fetch: () => Promise.resolve(new Response(null, { status: 401 }))
      })
    )
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const cardPlay = yield* HtmlPlay.make(Passkeys, {})
          const settingsPlay = yield* HtmlPlay.make(SecuritySettings, {
            emailAndPassword: { enabled: false }
          })
          const enabled = registered && installed
          for (const play of [cardPlay, settingsPlay]) {
            yield* play.expect(heading("Passkeys")).toHaveCount(enabled ? 1 : 0)
            yield* play
              .expect(Locator.text("No passkeys", { exact: true }))
              .toHaveCount(enabled ? 1 : 0)
          }
          expect(transport).toHaveBeenCalledTimes(enabled ? 2 : 0)
        })
      ).pipe(Effect.provide(layer))
    )
  }
)

it.each(["custom", "absent"] as const)(
  "stock SecuritySettings automatically contributes exactly the registered card: %s",
  (mode) => {
    const { passkey, layer } = fixture(mode)
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(SecuritySettings, {
            emailAndPassword: { enabled: false }
          })
          yield* play.expect(heading("Active sessions")).toExist()
          yield* play
            .expect(heading("Device keys"))
            .toHaveCount(mode === "custom" ? 1 : 0)
          expect(passkey.listUserPasskeys).toHaveBeenCalledTimes(
            mode === "custom" ? 1 : 0
          )
        })
      ).pipe(
        Effect.provide(
          Layer.merge(
            layer,
            securityViewLayer({
              fetch: () => Promise.resolve(new Response(null, { status: 401 }))
            })
          )
        )
      )
    )
  }
)
