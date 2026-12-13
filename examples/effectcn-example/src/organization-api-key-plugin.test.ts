import { apiKeyPlugin } from "@better-auth-ui/core/plugins/api-key"
import type { ApiKeyAuthClient } from "@better-auth-ui/core/plugins/api-key"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { makeOrganizationApiKeySettings } from "./components/auth/organization-api-keys/settings"
import { makeOrganizationApiKeys } from "./components/auth/organization-api-keys/organization-api-keys"
import { makeReadPersonalKeyPage } from "./components/auth/personal-api-keys/personal-api-keys"
import { expect, expectTypeOf, test, vi } from "vitest"
import {
  makeOrganizationKeyScope,
  type OrganizationKeySettings,
  type OrganizationKeyAccess
} from "./components/auth/organization-api-keys/client"

expectTypeOf<ApiKeyAuthClient>().toExtend<OrganizationKeySettings["client"]>()
type Api = OrganizationKeySettings["client"]["apiKey"]
function fixture() {
  const scope = { organizationId: "team", configId: "second" }
  const options = apiKeyPlugin({
    organization: true,
    configurations: [
      { id: "personal", label: "Personal" },
      { id: "second", label: "Second", organization: true }
    ]
  })
  const access: OrganizationKeyAccess = {
    organizationId: "team",
    role: "admin",
    read: true,
    create: true,
    update: true,
    delete: true
  }
  const reader = vi.fn<OrganizationKeySettings["readAccess"]>(() => access)
  const row = {
    id: "one",
    referenceId: "team",
    configId: "second",
    name: "Listed",
    enabled: true,
    createdAt: new Date(),
    requestCount: 0
  }
  const apiKey = {
    list: vi.fn<Api["list"]>().mockResolvedValue({
      data: {
        apiKeys: [
          row,
          { ...row, id: "foreign", referenceId: "other" },
          { ...row, id: "wrong-config", configId: "other" }
        ]
      },
      error: null
    }),
    create: vi
      .fn<Api["create"]>()
      .mockResolvedValue({ data: { key: "synthetic" }, error: null }),
    update: vi.fn<Api["update"]>().mockResolvedValue({
      data: { id: "one", name: "New" },
      error: null
    }),
    delete: vi
      .fn<Api["delete"]>()
      .mockResolvedValue({ data: { success: true }, error: null })
  }
  const args = {
    ...scope,
    client: { apiKey },
    options,
    readAccess: reader,
    creatorRole: "founder"
  }
  const card = makeOrganizationKeyScope(args)
  if (!card) throw new Error("Missing organization scope")
  return {
    args,
    access,
    reader,
    apiKey,
    card,
    signal: new AbortController().signal
  }
}
const button = (name: string) => HtmlLocator.role("button", { name })

test("unregistered, disabled or personal configurations never consult the reader or client", () => {
  const { args, reader, apiKey } = fixture()
  for (const options of [undefined, apiKeyPlugin()])
    expect(makeOrganizationKeyScope({ ...args, options })).toBeNull()
  expect(makeOrganizationKeyScope({ ...args, configId: "personal" })).toBeNull()
  expect(reader).not.toHaveBeenCalled()
  expect(apiKey.list).not.toHaveBeenCalled()
})
test("list and mutation requests use the selected scope and only listed IDs", async () => {
  const { card, apiKey, signal } = fixture()
  const page = await card.list(0, "createdAt:desc", signal)
  expect(page.rows.map((r) => r.id)).toStrictEqual(["one"])
  expect(apiKey.list).toHaveBeenCalledWith(
    expect.objectContaining({
      query: expect.objectContaining({
        configId: "second",
        organizationId: "team"
      })
    })
  )
  expect(await card.rename("foreign", "New", signal)).toBe(false)
  expect(apiKey.update).not.toHaveBeenCalled()
  expect(await card.rename("one", "New", signal)).toBe(true)
  expect(await card.remove("one", signal)).toBe(true)
  const reveal = vi.fn<(value: string) => void>()
  expect(await card.issue("Fresh", "never", signal, reveal)).toBe("created")
  expect(reveal).toHaveBeenCalledTimes(1)
  expect(apiKey.create).toHaveBeenCalledWith(
    expect.objectContaining({ configId: "second", organizationId: "team" })
  )
  expect(apiKey.update).toHaveBeenCalledWith(
    expect.objectContaining({ configId: "second", keyId: "one" })
  )
  expect(apiKey.delete).toHaveBeenCalledWith(
    expect.objectContaining({ configId: "second", keyId: "one" })
  )
})
test.each(["create", "update", "delete"] as const)(
  "denied %s permission does not grant a blanket admin override",
  async (action) => {
    const { card, access, apiKey, signal } = fixture()
    await card.list(0, "name:asc", signal)
    access[action] = false
    expect(card.permissions()?.[action]).toBe(false)
    const attempt = {
      create: () =>
        card.issue("test", "never", signal, () => {
          throw new Error("Unexpected reveal")
        }),
      update: () => card.rename("one", "New", signal),
      delete: () => card.remove("one", signal)
    }
    expect(await attempt[action]()).toBe(action === "create" ? "failed" : false)
    expect(apiKey[action]).not.toHaveBeenCalled()
    access.role = "member, founder"
    expect(card.permissions()?.[action]).toBe(true)
  }
)
test("organization configuration picker excludes personal choices and switches selection", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { args } = fixture()
        const options = apiKeyPlugin({
          organization: true,
          configurations: [
            ...args.options.configurations,
            { id: "third", label: "Third", organization: true }
          ]
        })
        const settings = makeOrganizationApiKeySettings({ ...args, options })
        if (!settings) throw new Error("Missing settings")
        const scene = yield* HtmlScene.make(settings, {})
        const select = HtmlLocator.label(options.localization.configuration)
        scene.expect(select).toHaveValue("second")
        scene
          .expect(HtmlLocator.role("option", { name: "Personal" }))
          .toBeAbsent()
        expect(
          scene.query(HtmlLocator.role("option", { name: "Third" }))
        ).toBeDefined()
        scene.change(select, "third")
        scene.expect(select).toHaveValue("third")
      })
    )
  ))
test("server denial invalidates even a creator snapshot", async () => {
  const { apiKey, access, card, signal } = fixture()
  access.role = "founder"
  await card.list(0, "name:asc", signal)
  apiKey.update.mockResolvedValueOnce({ data: null, error: { status: 403 } })
  await expect(card.rename("one", "New", signal)).rejects.toThrow(
    "Personal API key operation failed"
  )
  expect(card.permissions()).toBeNull()
  expect(await card.remove("one", signal)).toBe(false)
  expect(apiKey.delete).not.toHaveBeenCalled()
})
test("only granted actions render on the scoped card", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { args, card, access } = fixture()
        access.delete = false
        access.create = false
        const component = makeOrganizationApiKeys(args)
        if (!component) throw new Error("Missing organization component")
        const scene = yield* HtmlScene.make(component, {})
        const read = makeReadPersonalKeyPage(card).make({
          pageIndex: 0,
          sort: "createdAt:desc"
        })
        scene.resolve(read, yield* read.effect)

        scene.expect(button("Create API key")).toBeAbsent()
        scene.expect(button("Delete API key")).toBeAbsent()
        scene.expect(button("Edit API key")).toExist()
        access.read = false
        expect(makeOrganizationApiKeys(args)).toBeNull()
      })
    )
  ))
test("pending, denied, and other-organization access cannot list or reveal", async () => {
  const { reader, access, card, apiKey, signal } = fixture()
  for (const snapshot of [
    null,
    { ...access, read: false },
    { ...access, organizationId: "other" }
  ]) {
    reader.mockReturnValue(snapshot)
    await expect(card.list(0, "name:asc", signal)).rejects.toThrow(
      "Access unavailable"
    )
    expect(card.permissions()).toBeNull()
  }
  expect(apiKey.list).not.toHaveBeenCalled()
  reader.mockReturnValue(access)
  apiKey.create.mockImplementationOnce(() => {
    reader.mockReturnValue(null)
    return Promise.resolve({ data: { key: "synthetic" }, error: null })
  })
  const reveal = vi.fn<(value: string) => void>()
  expect(await card.issue("", "never", signal, reveal)).not.toBe("created")
  expect(reveal).not.toHaveBeenCalled()
})
