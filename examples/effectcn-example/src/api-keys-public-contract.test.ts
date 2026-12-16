import type { OrganizationKeySettings } from "./components/auth/organization-api-keys/client"
import { Html } from "effect/ui/html"
import { Effect, Schema, type Scope } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, test, vi } from "vitest"
import {
  ApiKeys,
  makeApiKeys,
  type ApiKeysProps
} from "./components/auth/api-keys"
import { ApiKeysEmpty } from "./components/auth/api-keys-empty"
import {
  apiKeyPlugin,
  makePersonalApiKeyClientAdapter,
  type PersonalApiKeyClient
} from "./components/auth/personal-api-keys/client"

const row = {
  id: "sample",
  name: "Example row",
  enabled: true,
  createdAt: new Date(0),
  requestCount: 0,
  configId: "organization",
  referenceId: "team"
}
type OrganizationApi = OrganizationKeySettings["client"]["apiKey"]
type PersonalApi = PersonalApiKeyClient["apiKey"]
// Both adapters share the spy, but only organization calls carry organizationId.
type Api = {
  [K in keyof PersonalApi]: (
    input: Parameters<PersonalApi[K]>[0] | Parameters<OrganizationApi[K]>[0]
  ) => ReturnType<OrganizationApi[K]>
}

function fixture() {
  const apiKey = {
    list: vi.fn<Api["list"]>().mockResolvedValue({
      data: {
        apiKeys: [
          row,
          { ...row, id: "other", referenceId: "other", name: "Other tenant" }
        ]
      },
      error: null
    }),
    create: vi
      .fn<Api["create"]>()
      .mockResolvedValue({ data: null, error: true }),
    update: vi
      .fn<Api["update"]>()
      .mockResolvedValue({ data: null, error: true }),
    delete: vi
      .fn<Api["delete"]>()
      .mockResolvedValue({ data: { success: true }, error: null })
  }
  const options = apiKeyPlugin({ organization: true })
  return {
    apiKey,
    bindings: {
      personal: makePersonalApiKeyClientAdapter({ apiKey }, options),
      organization: {
        client: { apiKey },
        organizationId: "team",
        creatorRole: "owner",
        options,
        readAccess: () => ({
          organizationId: "team",
          role: "member",
          read: true,
          create: false,
          update: true,
          delete: true
        })
      }
    }
  }
}

const run = <A, E>(
  effect: Effect.Effect<A, E, TestHost.TestHost | Scope.Scope>
) =>
  Effect.runPromise(
    effect.pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

const cases: ApiKeysProps[] = [
  { isPending: true },
  { organizationId: "" },
  { organizationId: "other" },
  { organizationId: "team", isPending: true }
]
test.each(cases)("suppresses all requests for %o", (props) =>
  run(
    Effect.gen(function* () {
      const { bindings, apiKey } = fixture()
      const play = yield* HtmlPlay.make(makeApiKeys(bindings), props)
      yield* play
        .expect(
          props.isPending
            ? Locator.attr("aria-busy", "true")
            : Locator.text("API key access unavailable.")
        )
        .toExist()
      expect(apiKey.list).not.toHaveBeenCalled()
    })
  )
)

test("keeps the card root, heading and sort while pending; reads once when its prop becomes ready", () =>
  run(
    Effect.gen(function* () {
      const { bindings, apiKey } = fixture()
      const Card = makeApiKeys(bindings)
      const Host = Html.component({
        name: "PendingHost",
        model: Schema.Boolean,
        message: Schema.Literal("Ready")
      }).make({
        init: () => true,
        update: () => false,
        view: (h, isPending) =>
          h.main.children(
            h.button.on("click", "Ready").children("Resolve"),
            Card(h, {
              props: { isPending, className: "custom flex", hideCreate: true }
            })
          )
      })
      const play = yield* HtmlPlay.make(Host, {})
      const root = Locator.and(
        Locator.className("custom"),
        HtmlLocator.role("region", { name: "API keys" })
      )
      yield* play.expect(root).toExist()
      yield* play
        .expect(Locator.and(root, Locator.className("grid")))
        .toBeAbsent()
      yield* play
        .expect(HtmlLocator.role("combobox", { name: "Sort by" }))
        .toBeDisabled()
      yield* play
        .expect(Locator.attr("aria-label", "Loading API keys…"))
        .toExist()
      yield* play.expect(Locator.className("animate-pulse")).toHaveCount(4)
      yield* play.expect(Locator.tag("dialog")).toBeAbsent()
      expect(apiKey.list).not.toHaveBeenCalled()
      yield* play.click(HtmlLocator.role("button", { name: "Resolve" }))
      yield* play.expect(root).toExist()
      yield* play.expect(Locator.text("Example row")).toExist()
      yield* play.expect(Locator.className("animate-pulse")).toBeAbsent()
      expect(apiKey.list).toHaveBeenCalledTimes(1)
    })
  ))

test("unbound card fails closed", () =>
  expect(
    run(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ApiKeys, {})
        yield* play
          .expect(Locator.text("API key access unavailable."))
          .toExist()
      })
    )
  ).resolves.toBeUndefined())

test.each(["pending", "mismatched", "denied"] as const)(
  "organization permission: %s",
  (state) =>
    run(
      Effect.gen(function* () {
        const { bindings, apiKey } = fixture()
        const organization = {
          ...bindings.organization,
          readAccess: () => {
            if (state === "pending") return "pending" as const
            if (state === "denied") return null
            return {
              ...bindings.organization.readAccess(),
              organizationId: "other"
            }
          }
        }
        const play = yield* HtmlPlay.make(
          makeApiKeys({ ...bindings, organization }),
          { organizationId: "team" }
        )
        yield* play
          .expect(
            state === "pending"
              ? Locator.attr("aria-busy", "true")
              : Locator.text("API key access unavailable.")
          )
          .toExist()
        expect(apiKey.list).not.toHaveBeenCalled()
      })
    )
)

test("organization card scopes reads and deletes and excludes hidden or unauthorized dialogs", () =>
  run(
    Effect.gen(function* () {
      const { bindings, apiKey } = fixture()
      const play = yield* HtmlPlay.make(makeApiKeys(bindings), {
        organizationId: "team",
        hideUpdate: true,
        className: "custom"
      })
      yield* play.expect(Locator.text("Example row")).toExist()
      yield* play.expect(Locator.text("Other tenant")).toBeAbsent()
      yield* play
        .expect(
          Locator.and(
            HtmlLocator.role("region", { name: "API keys" }),
            Locator.className("custom")
          )
        )
        .toExist()
      yield* play
        .expect(HtmlLocator.role("button", { name: "Edit API key" }))
        .toBeAbsent()
      yield* play.expect(Locator.tag("dialog")).toBeAbsent()
      expect(apiKey.list.mock.calls[0]?.[0]).toMatchObject({
        query: { organizationId: "team", configId: "organization" }
      })
      yield* play.click(HtmlLocator.role("button", { name: "Delete API key" }))
      yield* play.click(Locator.attr("type", "submit"))
      expect(apiKey.delete.mock.calls[0]?.[0]).toMatchObject({
        keyId: "sample",
        configId: "organization"
      })
    })
  ))

test("personal card hides all three actions and their dialogs", () =>
  run(
    Effect.gen(function* () {
      const { bindings, apiKey } = fixture()
      const play = yield* HtmlPlay.make(makeApiKeys(bindings), {
        hideCreate: true,
        hideUpdate: true,
        hideDelete: true
      })
      yield* play.expect(Locator.text("Example row")).toExist()
      expect(apiKey.list.mock.calls[0]?.[0].query).not.toHaveProperty(
        "organizationId"
      )
      for (const name of ["Create API key", "Edit API key", "Delete API key"])
        yield* play.expect(HtmlLocator.role("button", { name })).toBeAbsent()
      yield* play.expect(Locator.tag("dialog")).toBeAbsent()
    })
  ))

test.each([true, false])(
  "personal empty card respects hideCreate=%s",
  (hideCreate) =>
    run(
      Effect.gen(function* () {
        const { bindings, apiKey } = fixture()
        apiKey.list.mockResolvedValue({ data: { apiKeys: [] }, error: null })
        const play = yield* HtmlPlay.make(makeApiKeys(bindings), { hideCreate })
        yield* play
          .expect(HtmlLocator.role("heading", { name: "No API keys" }))
          .toExist()
        const bodyAction = HtmlLocator.role("button", {
          name: "Create API key No API keys"
        })
        if (hideCreate) {
          yield* play.expect(bodyAction).toBeAbsent()
          yield* play.expect(Locator.tag("dialog")).toBeAbsent()
        } else {
          yield* play.click(bodyAction)
          yield* play
            .expect(HtmlLocator.role("dialog", { name: "Create API key" }))
            .toExist()
        }
        expect(apiKey.create).not.toHaveBeenCalled()
      })
    )
)

test("standalone empty state does not invent an action", () =>
  expect(
    run(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ApiKeysEmpty, {
          title: "No keys",
          description: "Nothing to show"
        })
        yield* play
          .expect(HtmlLocator.role("heading", { name: "No keys" }))
          .toExist()
        yield* play.expect(Locator.text("Nothing to show")).toExist()
        yield* play.expect(HtmlLocator.role("button")).toBeAbsent()
      })
    )
  ).resolves.toBeUndefined())
