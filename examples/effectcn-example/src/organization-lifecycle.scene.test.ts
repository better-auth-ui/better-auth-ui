import { Deferred, Effect, Layer, Option, type Scope } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, expect, it, vi } from "vitest"
import {
  LifecycleActionResult,
  LifecycleCapabilityResult,
  type LifecycleReceipt,
  OrganizationLifecycleEvent,
  ReadOrganizationLifecycle,
  RunOrganizationLifecycleAction,
  organizationLifecycleCommandsLayer
} from "./components/auth/organization/lifecycle-commands"
import { organizationLifecycleLayer } from "./components/auth/organization/lifecycle-live"
import { OrganizationDangerZone } from "./components/auth/organization/organization-danger-zone"

const north = { organizationId: "north-id" }
const south = { organizationId: "south-id" }
const props = { ...north, name: "North Studio", slug: "north-studio" }
const leaveRequest = { ...north, action: "leave" } as const
const deleteRequest = { ...north, action: "delete" } as const
const loaded = (canDelete: boolean, target = north) =>
  LifecycleCapabilityResult.Loaded({ capability: { ...target, canDelete } })
const confirmed = (receipt: typeof LifecycleReceipt.Type) =>
  LifecycleActionResult.Confirmed({ receipt })
const button = (name: string) => HtmlLocator.role("button", { name })
const leave = button("Leave organization")
const remove = button("Delete organization")
const cancel = button("Cancel")
const alert = HtmlLocator.role("alert")
const dialog = HtmlLocator.role("alertdialog")
const form = (name: string) => HtmlLocator.role("form", { name })
const heading = HtmlLocator.role("heading", { name: "Danger zone" })
const card = HtmlLocator.role("region", { name: "Organization lifecycle" })
const readFailure = "Could not load organization actions."
const actionFailure = "Could not complete this organization action. Try again."

const fixture = () => {
  const reads: {
    organizationId: string
    reply: Deferred.Deferred<typeof LifecycleCapabilityResult.Type>
  }[] = []
  const actions: {
    request: typeof LifecycleReceipt.Type
    reply: Deferred.Deferred<typeof LifecycleActionResult.Type>
  }[] = []

  return {
    layer: Layer.merge(
      TestHost.layer(),
      organizationLifecycleCommandsLayer({
        read: ({ organizationId }) =>
          Effect.gen(function* () {
            const reply =
              yield* Deferred.make<typeof LifecycleCapabilityResult.Type>()
            reads.push({ organizationId, reply })
            return yield* Deferred.await(reply)
          }),
        runAction: (request) =>
          Effect.gen(function* () {
            const reply =
              yield* Deferred.make<typeof LifecycleActionResult.Type>()
            actions.push({ request, reply })
            return yield* Deferred.await(reply)
          })
      })
    ),
    reads: () => reads.map(({ organizationId }) => organizationId),
    actions: () => actions.map(({ request }) => request),
    finishRead: (
      index: number,
      result: typeof LifecycleCapabilityResult.Type
    ) => {
      const read = reads[index]
      if (read === undefined) throw new Error("Expected a lifecycle read")
      return Deferred.succeed(read.reply, result)
    },
    finishAction: (
      index: number,
      result: typeof LifecycleActionResult.Type
    ) => {
      const action = actions[index]
      if (action === undefined) throw new Error("Expected a lifecycle mutation")
      return Deferred.succeed(action.reply, result)
    }
  }
}

afterEach(() => vi.unstubAllGlobals())

it("keeps the shell while loading and reveals leave only after matching capabilities", () => {
  const lifecycle = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationDangerZone, props)
        expect(lifecycle.reads()).toStrictEqual([north.organizationId])
        yield* play.expect(heading).toHaveText("Danger zone")
        yield* play.expect(card).toHaveAttribute("aria-busy", "true")
        yield* play.expect(leave).toBeAbsent()
        yield* play.expect(remove).toBeAbsent()

        yield* lifecycle.finishRead(0, loaded(true, south))
        yield* play.expect(heading).toHaveText("Danger zone")
        yield* play.expect(alert).toHaveText(readFailure)
        yield* play.expect(leave).toBeAbsent()
        yield* play.expect(remove).toBeAbsent()
        yield* play.click(button("Try again"))
        expect(lifecycle.reads()).toStrictEqual([
          north.organizationId,
          north.organizationId
        ])
        yield* lifecycle.finishRead(1, loaded(false))
        yield* play.expect(leave).toBeDisabled(false)
        yield* play.expect(remove).toBeAbsent()
        expect(lifecycle.actions()).toStrictEqual([])
        expect(play.root.emitted).toStrictEqual([])
      }).pipe(Effect.provide(lifecycle.layer))
    )
  )
})

it("cancels with Cancel or the native Escape event, restores focus, and sends no mutation", () => {
  const lifecycle = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationDangerZone, props)
        yield* lifecycle.finishRead(0, loaded(true))
        yield* play.click(leave)
        yield* play.expect(dialog).toHaveAccessibleName("Leave organization")
        yield* play
          .expect(
            Locator.inside(
              dialog,
              Locator.text(
                "Leave this organization and lose access to its data and resources. You'll need a new invitation to rejoin."
              )
            )
          )
          .toExist()
        yield* play
          .expect(Locator.inside(dialog, Locator.text("North Studio")))
          .toHaveText("North Studio")
        yield* play.expect(cancel).toHaveAttribute("autofocus", "")
        yield* play.click(cancel)
        yield* play.expect(dialog).toBeAbsent()
        yield* play.expect(leave).toBeFocused()

        yield* play.click(remove)
        yield* play.expect(dialog).toHaveAccessibleName("Delete organization")
        yield* play
          .expect(
            Locator.inside(
              dialog,
              Locator.text(
                "Permanently delete this organization and all of its data. All members will lose access and this cannot be undone."
              )
            )
          )
          .toExist()
        yield* play
          .expect(Locator.inside(dialog, Locator.text("north-studio")))
          .toHaveText("north-studio")
        yield* play.fire(dialog, "cancel", {})
        yield* play.expect(dialog).toBeAbsent()
        yield* play.expect(remove).toBeFocused()
        expect(lifecycle.actions()).toStrictEqual([])
        expect(play.root.emitted).toStrictEqual([])
      }).pipe(Effect.provide(lifecycle.layer))
    )
  )
})

it.each([leaveRequest, deleteRequest])(
  "locks while $action is pending and only emits a matching receipt",
  (request) => {
    const lifecycle = fixture()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const name =
            request.action === "delete"
              ? "Delete organization"
              : "Leave organization"
          const play = yield* HtmlPlay.make(OrganizationDangerZone, props)
          yield* lifecycle.finishRead(0, loaded(true))
          yield* play.click(button(name))
          yield* play.submit(form(name))
          expect(lifecycle.actions()).toStrictEqual([request])
          yield* play.expect(cancel).toBeDisabled()
          yield* play
            .expect(Locator.inside(dialog, button(name)))
            .toBeDisabled()
          yield* play.fire(form(name), "submit", { fields: {} })
          yield* play.fire(dialog, "cancel", {})
          expect(lifecycle.actions()).toStrictEqual([request])

          yield* lifecycle.finishAction(0, LifecycleActionResult.Unavailable())
          yield* play.expect(alert).toHaveText(actionFailure)
          yield* play.expect(cancel).toBeDisabled(false)
          expect(play.root.emitted).toStrictEqual([])

          yield* play.submit(form(name))
          yield* lifecycle.finishAction(
            1,
            confirmed({
              ...request,
              action: request.action === "delete" ? "leave" : "delete"
            })
          )
          yield* play.expect(alert).toHaveText(actionFailure)
          expect(play.root.emitted).toStrictEqual([])

          yield* play.submit(form(name))
          yield* lifecycle.finishAction(2, confirmed(request))
          yield* play.expect(dialog).toBeAbsent()
          yield* play.expect(leave).toBeAbsent()
          yield* play.expect(remove).toBeAbsent()
          expect(play.root.emitted).toStrictEqual([
            OrganizationLifecycleEvent.Completed(request)
          ])
          expect(lifecycle.actions()).toStrictEqual([request, request, request])
        }).pipe(Effect.provide(lifecycle.layer))
      )
    )
  }
)

it("discards the old target's pending action when the opened organization changes", () => {
  const lifecycle = fixture()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationDangerZone, props)
        yield* lifecycle.finishRead(0, loaded(true))
        yield* play.click(leave)
        yield* play.submit(form("Leave organization"))
        expect(lifecycle.actions()).toStrictEqual([leaveRequest])

        play.root.setProps({ ...south, name: "South Studio" })
        yield* play.expect(dialog).toBeAbsent()
        yield* play.expect(leave).toBeAbsent()
        expect(lifecycle.reads()).toStrictEqual([
          north.organizationId,
          south.organizationId
        ])
        yield* lifecycle.finishAction(0, confirmed(leaveRequest))
        yield* play.expect(leave).toBeAbsent()
        expect(play.root.emitted).toStrictEqual([])

        yield* lifecycle.finishRead(1, loaded(false, south))
        yield* play.click(leave)
        yield* play
          .expect(Locator.inside(dialog, Locator.text("South Studio")))
          .toHaveText("South Studio")
        yield* play.submit(form("Leave organization"))
        expect(lifecycle.actions()).toStrictEqual([
          leaveRequest,
          { ...south, action: "leave" }
        ])
        yield* lifecycle.finishAction(1, confirmed(leaveRequest))
        yield* play.expect(alert).toHaveText(actionFailure)
        expect(play.root.emitted).toStrictEqual([])
      }).pipe(Effect.provide(lifecycle.layer))
    )
  )
})

const layer = Layer.mergeAll(
  organizationLifecycleLayer(),
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)
const run = <A>(
  effect: Effect.Effect<A, never, Layer.Success<typeof layer> | Scope.Scope>
) => Effect.runPromise(effect.pipe(Effect.provide(layer), Effect.scoped))
const get = ReadOrganizationLifecycle.pipe(
  Effect.flatMap((service) => service(north))
)
const post = (request: typeof leaveRequest | typeof deleteRequest) =>
  RunOrganizationLifecycleAction.pipe(
    Effect.flatMap((service) => service(request))
  )
const stub = (response: Response) => {
  const fetch = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(response)
  vi.stubGlobal("fetch", fetch)
  return fetch
}
const endpoint = "/api/auth/organization-settings/lifecycle/north-id"
const fetchOptions = {
  credentials: "same-origin",
  redirect: "error",
  cache: "no-store",
  signal: expect.any(AbortSignal)
}

it("reads capability from the private opened-organization path", async () => {
  const fetch = stub(Response.json({ ...north, canDelete: false }))
  expect(await run(get)).toStrictEqual(loaded(false))
  expect(fetch.mock.calls).toStrictEqual([
    [endpoint, { ...fetchOptions, method: "GET" }]
  ])
})

it.each([leaveRequest, deleteRequest])(
  "posts exactly {} for $action and decodes the matched receipt",
  async (request) => {
    const fetch = stub(Response.json(request))
    expect(await run(post(request))).toStrictEqual(
      LifecycleActionResult.Confirmed({ receipt: request })
    )
    expect(fetch.mock.calls).toStrictEqual([
      [
        `${endpoint}/${request.action}`,
        {
          ...fetchOptions,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }
      ]
    ])
  }
)

it.each([
  [
    "denial",
    () => Response.json({ ...leaveRequest, secret: "private" }, { status: 403 })
  ],
  ["wrong organization", () => Response.json({ ...south, action: "leave" })],
  ["wrong action", () => Response.json(deleteRequest)],
  ["extra fields", () => Response.json({ ...leaveRequest, secret: "private" })],
  ["malformed response", () => new Response("not JSON")]
] as const)(
  "returns a generic failure without retrying on %s",
  async (_, response) => {
    const fetch = stub(response())
    expect(await run(post(leaveRequest))).toStrictEqual(
      LifecycleActionResult.Unavailable()
    )
    expect(fetch).toHaveBeenCalledTimes(1)
  }
)
