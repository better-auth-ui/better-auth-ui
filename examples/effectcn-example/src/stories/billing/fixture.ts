import type {
  BillingAdapter,
  BillingScope
} from "@better-auth-ui/core/plugins/billing"
import { Effect, Fiber, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import { billingPlugin, billingTab } from "../../components/auth/billing-plugin"

const host = document.querySelector("main")
const output = document.querySelector("output")
if (!host || !output) throw new Error("Missing billing fixture elements")

function click(selector: string) {
  return new Promise<void>((resolve) => {
    document.querySelector(selector)?.addEventListener(
      "click",
      () => {
        resolve()
      },
      { once: true }
    )
  })
}

const reads = click("#reads")
const checkout = click("#checkout")

function slug(scope: BillingScope) {
  if (
    scope.type !== "organization" ||
    scope.organizationId !== `org-${scope.organizationSlug}`
  )
    throw new Error("Unexpected scope")
  return scope.organizationSlug
}

async function pendingRead(
  scope: BillingScope,
  operation: string,
  signal?: AbortSignal
) {
  const name = slug(scope)
  if (name === "north") {
    output?.append(`${operation}:started `)
    signal?.addEventListener(
      "abort",
      () => output?.append(`${operation}:aborted `),
      { once: true }
    )
    // Deliberately resolve even after abort, as a non-cooperative provider might.
    await reads
    output?.append(`${operation}:resolved `)
  }
  return name
}

const unexpected = () =>
  Promise.reject(new Error("Unexpected billing operation"))
const adapter: BillingAdapter = {
  id: "synthetic",
  supports: { cancel: false, restore: false, seats: false },
  async listPlans(scope, signal) {
    const name = await pendingRead(scope, "plans", signal)
    return [
      {
        id: name,
        name: `${name} Pro`,
        prices: [
          { id: "monthly", amount: 2000, currency: "USD", interval: "month" }
        ]
      }
    ]
  },
  async getState(scope, signal) {
    const name = await pendingRead(scope, "state", signal)
    return { usage: [{ id: name, label: `${name} usage`, used: 4, limit: 10 }] }
  },
  async checkout(scope, input) {
    output.append(`checkout:${slug(scope)}:${input.planId}:${input.priceId} `)
    await checkout
    output.append("checkout:resolved ")
    return { url: "#stale-checkout" }
  },
  openPortal: unexpected,
  cancel: unexpected,
  restore: unexpected,
  updateSeats: unexpected
}

const settings = { plugins: [billingPlugin({ adapter, organization: true })] }
const tab = (name: string) =>
  Option.getOrThrow(
    billingTab(settings, {
      type: "organization",
      organizationId: `org-${name}`,
      organizationSlug: name
    })
  )

const mount = (next: ReturnType<typeof tab>) => {
  host.dataset["key"] = next.key
  return Effect.gen(function* () {
    yield* BrowserHost.mountEffect(next.component, {}, host)
    yield* Effect.never
  }).pipe(Effect.scoped, Effect.runFork)
}

Effect.runFork(
  Effect.gen(function* () {
    const north = mount(tab("north"))
    yield* Effect.promise(() => click("#switch"))

    const next = tab("south")
    if (next.key === host.dataset["key"]) return
    yield* Fiber.interrupt(north)
    const south = mount(next)

    yield* Effect.promise(() => click("#unmount"))
    yield* Fiber.interrupt(south)
    output.append("unmounted ")
  })
)
