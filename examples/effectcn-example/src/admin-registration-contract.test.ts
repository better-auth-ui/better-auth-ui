import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { expect, it, vi } from "vitest"
import { adminPlugin, readAdminMenuItem } from "./components/auth/admin-plugin"
import {
  RestoreAdminSession,
  StopImpersonating,
  stopImpersonatingLayer
} from "./components/auth/stop-impersonating"

const impersonated = { session: { impersonatedBy: "fixture-actor" } }
const plugin = adminPlugin({
  localization: { stopImpersonating: "End preview" }
})
const item = HtmlLocator.role("menuitem", { name: "End preview" })

it("contributes the localized menu item only for an installed plugin and impersonated session", () => {
  expect(Option.isNone(readAdminMenuItem({ plugins: [] }, impersonated))).toBe(
    true
  )
  for (const session of [
    null,
    { session: {} },
    { session: { impersonatedBy: "" } }
  ]) {
    expect(
      Option.isNone(readAdminMenuItem({ plugins: [plugin] }, session))
    ).toBe(true)
  }
  const binding = Option.getOrThrow(
    readAdminMenuItem({ plugins: [plugin] }, impersonated)
  )
  expect(binding.component).toBe(StopImpersonating)
  expect(binding.props.label).toBe("End preview")
})

it.each(["restored", "unconfirmed"] as const)(
  "waits for the provider before handling %s",
  (outcome) =>
    Effect.gen(function* () {
      const binding = Option.getOrThrow(
        readAdminMenuItem({ plugins: [plugin] }, impersonated)
      )
      const scene = yield* HtmlScene.make(binding.component, binding.props)
      scene
        .click(item)
        .keepPending(RestoreAdminSession)
        .expect(item)
        .toHaveAttribute("disabled", "")
      scene.check((current) => {
        expect(current.emitted).toStrictEqual([])
      })
      scene.resolve(RestoreAdminSession, outcome)
      expect(scene.current.emitted).toHaveLength(outcome === "restored" ? 1 : 0)
      if (outcome === "restored")
        scene
          .emitted({ _tag: "StoppedImpersonating" })
          .expect(item)
          .toBeAbsent()
      else scene.expect(HtmlLocator.role("alert")).toExist()
    }).pipe(Effect.scoped, Effect.runPromise)
)

it("confirms only a restored session returned by the provider", async () => {
  const data = {
    user: { id: "fixture-actor" },
    session: { userId: "fixture-actor" }
  }
  const stopImpersonating = vi
    .fn<
      Parameters<typeof stopImpersonatingLayer>[0]["admin"]["stopImpersonating"]
    >()
    .mockResolvedValueOnce({ data, error: null })
    .mockResolvedValueOnce({ data, error: {} })
    .mockResolvedValueOnce({ data: null, error: null })
    .mockRejectedValueOnce(new Error("offline"))
  const run = () =>
    RestoreAdminSession.make().effect.pipe(
      Effect.provide(stopImpersonatingLayer({ admin: { stopImpersonating } })),
      Effect.runPromise
    )
  expect(await run()).toBe("restored")
  for (let index = 0; index < 3; index++)
    expect(await run()).toBe("unconfirmed")
  expect(stopImpersonating).toHaveBeenCalledTimes(4)
})
