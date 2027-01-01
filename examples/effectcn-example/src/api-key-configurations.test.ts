import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { expect, test } from "vitest"
import {
  apiKeyPlugin,
  makePersonalApiKeyClientAdapter,
  makePersonalApiKeys,
  type PersonalApiKeyClient
} from "./components/auth/api-key-plugin"
import { makeCaptureIssuance } from "./components/auth/personal-api-keys/create-and-reveal"
import { makeReadPersonalKeyPage } from "./components/auth/personal-api-keys/personal-api-keys"

function fixture() {
  const calls: string[] = []
  const apiKey: PersonalApiKeyClient["apiKey"] = {
    list: ({ query }) => {
      calls.push(`list:${query.configId}:${query.offset}:${query.limit}`)
      const row = {
        id: "row",
        name: query.configId,
        configId: query.configId,
        createdAt: new Date(0),
        enabled: true,
        requestCount: 0
      }
      return Promise.resolve({
        data: { apiKeys: [row, { ...row, id: "extra" }] },
        error: null
      })
    },
    create: ({ configId }) => {
      calls.push(`create:${configId}`)
      return Promise.resolve({ data: { key: "test-only" }, error: null })
    },
    update: ({ configId, keyId, name }) => {
      calls.push(`update:${configId}`)
      return Promise.resolve({ data: { id: keyId, name }, error: null })
    },
    delete: ({ configId }) => {
      calls.push(`delete:${configId}`)
      return Promise.resolve({ data: { success: true }, error: null })
    }
  }
  const options = apiKeyPlugin({
    configurations: [
      { id: "first", label: "First configuration" },
      { id: "second", label: "Second configuration", organization: false },
      { id: "org", label: "Other scope", organization: true }
    ],
    pageSize: 1,
    localization: { configuration: "Key profile" }
  })
  return {
    adapter: makePersonalApiKeyClientAdapter({ apiKey }, options),
    calls
  }
}

test("selecting a personal configuration resets the page and drops old rows", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { adapter, calls } = fixture()
        const scene = yield* HtmlScene.make(makePersonalApiKeys(adapter), {})
        const create = HtmlLocator.role("button", { name: "Create API key" })
        const triggerId = scene.get(create).attrs?.["id"]
        if (!triggerId) throw new Error("Missing create trigger")
        scene.expectMount(makeCaptureIssuance(adapter)({ triggerId }))
        const select = HtmlLocator.role("combobox", { name: "Key profile" })
        scene.expect(select).toHaveValue("first")
        scene
          .expect(HtmlLocator.role("option", { name: "Other scope" }))
          .toBeAbsent()
        const page = (pageIndex: number, configId: string) =>
          makeReadPersonalKeyPage(adapter).make({
            pageIndex,
            sort: "createdAt:desc",
            configId
          })
        const first = page(0, "first")
        scene.resolve(first, yield* first.effect)
        scene.click(HtmlLocator.role("button", { name: "Next page" }))
        const next = page(1, "first")
        scene.resolve(next, yield* next.effect)
        scene.change(select, "second")
        scene.expect(HtmlLocator.role("listitem")).toBeAbsent()
        const second = page(0, "second")
        scene.resolve(second, yield* second.effect)
        scene.expect(select).toHaveValue("second")
        scene.click(HtmlLocator.role("button", { name: "Create API key" }))
        scene.expect(HtmlLocator.label("Key profile")).toHaveValue("second")
        scene.change(HtmlLocator.label("Key profile"), "first")
        scene.expect(HtmlLocator.role("listitem")).toBeAbsent()
        scene.resolve(first, yield* first.effect)
        scene.expect(HtmlLocator.label("Key profile")).toHaveValue("first")
        expect(calls).toStrictEqual([
          "list:first:0:2",
          "list:first:1:2",
          "list:second:0:2",
          "list:first:0:2"
        ])
      })
    )
  ))

test("routes each write to its selected personal configuration and rejects organization choices before transport", async () => {
  const { adapter, calls } = fixture()
  const signal = new AbortController().signal
  expect(await adapter.issue("name", "30", signal, () => {}, "second")).toBe(
    "created"
  )
  expect(await adapter.rename("row", "name", signal, "second")).toBe(true)
  expect(await adapter.remove("row", signal, "second")).toBe(true)
  expect(await adapter.issue("name", "30", signal, () => {}, "org")).toBe(
    "failed"
  )
  expect(calls).toStrictEqual([
    "create:second",
    "update:second",
    "delete:second"
  ])
})
