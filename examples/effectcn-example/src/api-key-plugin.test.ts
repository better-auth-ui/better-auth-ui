import type { ApiKeyAuthClient } from "@better-auth-ui/core/plugins/api-key"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { makeCaptureIssuance } from "./components/auth/personal-api-keys/create-and-reveal"
import { makeReadPersonalKeyPage } from "./components/auth/personal-api-keys/personal-api-keys"
import { expectTypeOf, expect, test } from "vitest"
import {
  type PersonalApiKeyClient,
  apiKeyPlugin,
  makePersonalApiKeyClientAdapter,
  makePersonalApiKeys
} from "./components/auth/api-key-plugin"

expectTypeOf<ApiKeyAuthClient>().toExtend<PersonalApiKeyClient>()

test.each([true, false])(
  "localized personal card renders configured expiration: %s",
  (enabled) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const plugin = apiKeyPlugin({
            pageSize: 3,
            keyExpiration: enabled
              ? { intervals: [2, 7], defaultInterval: 7, allowNever: false }
              : false,
            localization: { apiKeys: "Personal tokens", expiration: "Lifetime" }
          })
          const client = clientFixture()
          const adapter = makePersonalApiKeyClientAdapter(client, plugin)
          const scene = yield* HtmlScene.make(makePersonalApiKeys(adapter), {})
          const create = HtmlLocator.role("button", { name: "Create API key" })
          const triggerId = scene.get(create).attrs?.["id"]
          if (!triggerId) throw new Error("Missing create trigger")
          scene.expectMount(makeCaptureIssuance(adapter)({ triggerId }))
          const read = makeReadPersonalKeyPage(adapter).make({
            pageIndex: 0,
            sort: "createdAt:desc"
          })
          scene.resolve(read, yield* read.effect)
          expect(client.queries).toStrictEqual([
            {
              configId: "default",
              offset: 0,
              limit: 4,
              sortBy: "createdAt",
              sortDirection: "desc"
            }
          ])
          scene
            .expect(HtmlLocator.role("heading", { name: "Personal tokens" }))
            .toExist()
          scene.click(create)
          const select = scene.query(HtmlLocator.label("Lifetime"))
          expect(select !== undefined).toBe(enabled)
          if (enabled) {
            scene.expect(HtmlLocator.label("Lifetime")).toHaveValue("7")
            scene
              .expect(HtmlLocator.role("option", { name: "7 days" }))
              .toExist()
            scene
              .expect(HtmlLocator.role("option", { name: "Never" }))
              .toBeAbsent()
          }
        })
      )
    )
)

const signal = new AbortController().signal
const marker = "synthetic-only"

function clientFixture() {
  const creates: object[] = []
  const queries: object[] = []
  const row = {
    id: "row",
    name: "Example",
    start: "public",
    createdAt: new Date(0),
    enabled: true,
    requestCount: 0,
    key: marker
  }
  const apiKey = {
    list: ({ query }: { query: object }) => {
      queries.push(query)
      return Promise.resolve({ data: { apiKeys: [row, row] }, error: null })
    },
    create: (input: object) => {
      creates.push(input)
      return Promise.resolve({ data: { key: marker }, error: null })
    },
    update: () =>
      Promise.resolve({ data: { id: "row", name: "New" }, error: null }),
    delete: () => Promise.resolve({ data: { success: true }, error: null })
  }
  return { apiKey, creates, queries }
}

test("pages personal metadata without returning provider key fields", async () => {
  const client = clientFixture()
  const plugin = apiKeyPlugin({
    pageSize: 1.8,
    localization: { name: "Alias" }
  })
  const adapter = makePersonalApiKeyClientAdapter(client, plugin)
  const page = await adapter.list(2, "name:asc", signal)
  expect(client.queries).toStrictEqual([
    {
      configId: "default",
      limit: 2,
      offset: 2,
      sortBy: "name",
      sortDirection: "asc"
    }
  ])
  expect(JSON.stringify(page)).not.toContain(marker)
  expect(page.rows).toHaveLength(1)
  expect(page.hasNext).toBe(true)
  expect(plugin.localization.name).toBe("Alias")
  expect(await adapter.rename("row", "New", signal)).toBe(true)
  expect(await adapter.remove("row", signal)).toBe(true)
})

test("validates expiration before issuing, omits disabled expiration, and reveals only via callback", async () => {
  const client = clientFixture()
  for (const expiration of [
    false,
    { intervals: [7], allowNever: false }
  ] as const) {
    const adapter = makePersonalApiKeyClientAdapter(
      client,
      apiKeyPlugin({ keyExpiration: expiration })
    )
    let revealed = false
    const reveal = (value: string) => {
      revealed = value === marker
    }
    const before = client.creates.length
    expect(await adapter.issue("", "90", signal, reveal)).toBe("failed")
    expect(client.creates).toHaveLength(before)
    expect(revealed).toBe(false)
    expect(
      await adapter.issue("", expiration ? "7" : null, signal, reveal)
    ).toBe("created")
    expect(revealed).toBe(true)
    const input = client.creates.at(-1)
    expect(input && "expiresIn" in input ? input.expiresIn : null).toBe(
      expiration ? 604_800 : null
    )
  }
})
