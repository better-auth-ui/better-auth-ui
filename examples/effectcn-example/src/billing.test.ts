import {
  billingScopeKey,
  type BillingAdapter,
  type BillingScope,
  type BillingState
} from "@better-auth-ui/core/plugins/billing"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, test, vi } from "vitest"
import {
  billingPlugin,
  readBillingOptions
} from "./components/auth/billing-plugin"
import { makeBillingSettings } from "./components/auth/billing/billing-settings"
import { Action, billingCommands } from "./components/auth/billing/commands"

const user = { type: "user", userId: "user-1" } as const
const team = {
  type: "organization",
  organizationId: "org-1",
  organizationSlug: "north"
} as const
const other = { ...team, organizationId: "org-2", organizationSlug: "south" }
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })

function fixture() {
  const subscription = {
    id: "sub-north",
    planId: "starter",
    planName: "North Starter",
    status: "active",
    seats: 3
  } as const
  const state: BillingState = {
    subscription: { ...subscription },
    usage: [{ id: "builds", label: "Builds", used: 37, limit: 50 }]
  }
  const adapter = {
    id: "local",
    supports: { cancel: true, restore: true, seats: true },
    listPlans: vi.fn<BillingAdapter["listPlans"]>(() =>
      Promise.resolve([
        {
          id: "pro",
          name: "Pro",
          seatBased: true,
          prices: [
            {
              id: "monthly",
              amount: 2000,
              currency: "USD",
              interval: "month" as const
            },
            {
              id: "annual",
              amount: 19_200,
              currency: "USD",
              interval: "year" as const
            },
            {
              id: "once",
              amount: 40_000,
              currency: "USD",
              interval: "one-time" as const
            }
          ]
        }
      ])
    ),
    getState: vi.fn<BillingAdapter["getState"]>((scope) =>
      Promise.resolve(
        billingScopeKey(scope) === billingScopeKey(team)
          ? structuredClone(state)
          : { usage: [] }
      )
    ),
    checkout: vi.fn<BillingAdapter["checkout"]>(() => Promise.resolve({})),
    openPortal: vi.fn<BillingAdapter["openPortal"]>(() => Promise.resolve({})),
    cancel: vi.fn<BillingAdapter["cancel"]>(() => {
      state.subscription = { ...subscription, cancelAtPeriodEnd: true }
      return Promise.resolve({})
    }),
    restore: vi.fn<BillingAdapter["restore"]>(() => {
      state.subscription = { ...subscription }
      return Promise.resolve({})
    }),
    updateSeats: vi.fn<BillingAdapter["updateSeats"]>(() => Promise.resolve({}))
  } satisfies BillingAdapter
  const options = (scope: BillingScope) =>
    Option.getOrThrow(
      readBillingOptions(
        {
          plugins: [
            billingPlugin({
              adapter,
              organization: true,
              localization: { billing: "Payments" }
            })
          ]
        },
        scope
      )
    )
  return { adapter, options }
}

test("requires explicit scope registration and rejects unsupported providers", () => {
  const { adapter } = fixture()
  expect(Option.isNone(readBillingOptions({ plugins: [] }, user))).toBe(true)
  const plugins = [billingPlugin({ adapter })]
  expect(Option.isSome(readBillingOptions({ plugins }, user))).toBe(true)
  expect(Option.isNone(readBillingOptions({ plugins }, team))).toBe(true)
  expect(
    Option.isNone(
      readBillingOptions(
        { plugins: [billingPlugin({ adapter, user: false })] },
        user
      )
    )
  ).toBe(true)
  expect(
    Option.isNone(
      readBillingOptions(
        { plugins: [billingPlugin({ adapter, organization: true })] },
        { ...team, organizationId: "" }
      )
    )
  ).toBe(true)
  expect(() =>
    billingPlugin({
      adapter: { ...adapter, scopes: { user: true, organization: false } },
      organization: true
    })
  ).toThrow(/explicit organization/u)
})

test("aborts both scoped reads on interruption", async () => {
  const { adapter, options } = fixture()
  adapter.getState.mockReturnValue(new Promise(() => {}))
  adapter.listPlans.mockReturnValue(new Promise(() => {}))
  const abort = new AbortController()
  const work = Effect.runPromiseExit(
    billingCommands(options(team)).read.make().effect,
    { signal: abort.signal }
  )
  await vi.waitFor(() => {
    expect(adapter.getState).toHaveBeenCalledOnce()
  })
  abort.abort()
  await work
  for (const read of [adapter.listPlans, adapter.getState])
    expect(read).toHaveBeenCalledWith(
      team,
      expect.objectContaining({ aborted: true })
    )
})

test("isolates personal and organization views, checkout prices and scoped actions", () =>
  Effect.gen(function* () {
    const { adapter, options } = fixture()
    const mount = (scope: BillingScope) =>
      Effect.gen(function* () {
        const binding = options(scope)
        const scene = yield* HtmlScene.make(makeBillingSettings(binding), {})
        const commands = billingCommands(binding)
        const read = commands.read.make()
        scene.expect(Locator.text("Payments")).toExist()
        scene.resolve(read, yield* read.effect)
        expect(adapter.listPlans).toHaveBeenLastCalledWith(
          scope,
          expect.any(AbortSignal)
        )
        expect(adapter.getState).toHaveBeenLastCalledWith(
          scope,
          expect.any(AbortSignal)
        )
        return { scene, commands, read }
      })
    const { scene, commands, read } = yield* mount(team)
    scene.expect(Locator.text("North Starter")).toExist()
    scene.expect(Locator.text("Builds")).toExist()
    scene.click(button("Cancel subscription"))
    scene.click(button("Cancel"))
    expect(adapter.cancel).not.toHaveBeenCalled()
    for (const restore of [false, true]) {
      scene.click(
        button(restore ? "Restore subscription" : "Cancel subscription")
      )
      scene.click(button("Confirm"))
      const action = restore
        ? Action.Restore({ subscriptionId: "sub-north" })
        : Action.Cancel({ subscriptionId: "sub-north" })
      const run = commands.submit.make({ action })
      scene.resolve(run, yield* run.effect)
      expect(restore ? adapter.restore : adapter.cancel).toHaveBeenCalledWith(
        team,
        "sub-north"
      )
      scene.resolve(read, yield* read.effect)
    }
    scene.type(HtmlLocator.label("Seats"), "5")
    scene.click(button("Update seats"))
    const seats = commands.submit.make({
      action: Action.Seats({ subscriptionId: "sub-north", seats: 5 })
    })
    scene.resolve(seats, yield* seats.effect)
    expect(adapter.updateSeats).toHaveBeenCalledWith(team, "sub-north", 5)
    scene.resolve(read, yield* read.effect)

    for (const scope of [other, user]) {
      const checkout = yield* mount(scope)
      checkout.scene.expect(Locator.text("North Starter")).toBeAbsent()
      checkout.scene.expect(Locator.text("Builds")).toBeAbsent()
      checkout.scene.expect(button(/one time/u)).toExist()
      checkout.scene.expect(button(/per month/u)).toExist()
      checkout.scene.click(button(/per year/u))
      const input = { planId: "pro", priceId: "annual", seats: 1 }
      const run = checkout.commands.submit.make({
        action: Action.Checkout(input)
      })
      checkout.scene.resolve(run, yield* run.effect)
      expect(adapter.checkout).toHaveBeenLastCalledWith(scope, input)
      checkout.scene.resolve(checkout.read, yield* checkout.read.effect)
    }
  }).pipe(Effect.scoped, Effect.runPromise))

test("unsupported headless actions never reach the adapter", async () => {
  const { adapter, options } = fixture()
  Object.assign(adapter.supports, {
    cancel: false,
    restore: false,
    seats: false
  })
  const { submit } = billingCommands(options(team))
  const subscriptionId = "sub-north"
  for (const action of [
    Action.Cancel({ subscriptionId }),
    Action.Restore({ subscriptionId }),
    Action.Seats({ subscriptionId, seats: 4 })
  ]) {
    expect(await Effect.runPromise(submit.make({ action }).effect)).toBe(false)
  }
  expect(adapter.cancel).not.toHaveBeenCalled()
  expect(adapter.restore).not.toHaveBeenCalled()
  expect(adapter.updateSeats).not.toHaveBeenCalled()
})

test("portal fallback, safe failure and retry", () =>
  Effect.gen(function* () {
    const { adapter, options } = fixture()
    Object.assign(adapter.supports, { cancel: false, seats: false })
    adapter.getState.mockRejectedValueOnce(new Error("provider details"))
    const binding = options(team)
    const scene = yield* HtmlScene.make(makeBillingSettings(binding), {})
    const commands = billingCommands(binding)
    const read = commands.read.make()
    scene.resolve(read, yield* read.effect)
    scene.expect(Locator.text("provider details")).toBeAbsent()
    scene.click(button("Retry"))
    scene.resolve(read, yield* read.effect)
    scene.expect(button("Cancel subscription")).toBeAbsent()
    scene.expect(button("Update seats")).toBeAbsent()
    scene.click(button("Manage billing"))
    const portal = commands.submit.make({ action: Action.Portal() })
    scene.resolve(portal, yield* portal.effect)
    expect(adapter.openPortal).toHaveBeenCalledWith(team)
    scene.resolve(read, yield* read.effect)
  }).pipe(Effect.scoped, Effect.runPromise))
