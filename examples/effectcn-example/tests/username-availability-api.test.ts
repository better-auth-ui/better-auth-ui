import { request } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const endpoint = "/api/auth/is-username-available"
const username = "disposable.handle"
const registration = {
  name: "Fixture",
  email: "handle@example.test",
  password: "disposable-fixture-password",
  username
}

it("keeps availability closed by default and preserves the seeded username credential", async () => {
  const example = await startExample({ port: 0, database: "fixture" })
  const api = await request.newContext({
    baseURL: example.origin,
    extraHTTPHeaders: { Origin: example.origin },
    maxRedirects: 0
  })
  try {
    expect((await api.post(endpoint, { data: { username } })).status()).toBe(
      404
    )
    expect(
      (
        await api.post("/api/auth/sign-in/username", {
          data: { username: "fixture.account", password: fixture.password }
        })
      ).status()
    ).toBe(200)
  } finally {
    await api.dispose()
    await example.close()
  }
})

const renderDocument = () => Promise.resolve('<main id="app"></main>')

it("only admits exact same-origin POST and asks the provider about the registered credential", async () => {
  const usernameOptions = {
    isUsernameAvailable: true,
    displayUsername: true,
    minUsernameLength: 5,
    maxUsernameLength: 18,
    usernamePrefix: "@",
    localization: { username: "Handle's <label> & copy" }
  }
  const example = await startExample({
    port: 0,
    database: "fixture",
    usernameOptions,
    renderAccountDocument: renderDocument,
    renderAuthDocument: renderDocument
  })
  const api = await request.newContext({
    baseURL: example.origin,
    maxRedirects: 0
  })
  const headers = { Origin: example.origin }
  const available = () => api.post(endpoint, { headers, data: { username } })
  try {
    expect((await api.get(endpoint)).status()).toBe(404)
    expect(
      (
        await api.post(`${endpoint}?ignored`, { headers, data: { username } })
      ).status()
    ).toBe(404)
    for (const foreign of [
      {},
      { Origin: "http://foreign.example.test" },
      { ...headers, "Sec-Fetch-Site": "cross-site" }
    ]) {
      expect(
        (
          await api.post(endpoint, { headers: foreign, data: { username } })
        ).status()
      ).toBe(403)
    }
    const before = await available()
    expect(before.status()).toBe(200)
    expect(before.headers()["cache-control"]).toBe("no-store")
    expect(await before.json()).toStrictEqual({ available: true })
    expect(before.headers()["set-cookie"]).toBeUndefined()
    expect(await (await api.get("/api/auth/get-session")).json()).toBeNull()
    expect(
      (
        await api.post("/api/auth/sign-up/email", {
          headers,
          data: { ...registration, username: "abcd" }
        })
      ).status()
    ).toBe(400)
    expect(
      (
        await api.post("/api/auth/sign-up/email", {
          headers,
          data: { ...registration, username: "x".repeat(19) }
        })
      ).status()
    ).toBe(400)
    expect(
      (
        await api.post("/api/auth/sign-up/email", {
          headers,
          data: registration
        })
      ).status()
    ).toBe(200)
    const after = await available()
    expect(after.status()).toBe(200)
    expect(await after.json()).toStrictEqual({ available: false })
    for (const path of [
      "/auth/sign-up",
      "/auth/sign-in",
      "/settings/account"
    ]) {
      const page = await api.get(path)
      expect(page.status()).toBe(200)
      const html = await page.text()
      const dataset = html.match(/\bdata-username-plugin='([^']*)'/gu)
      expect(dataset).toHaveLength(1)
      expect(
        JSON.parse(
          dataset?.[0]?.slice("data-username-plugin='".length, -1) ?? "null"
        )
      ).toStrictEqual(usernameOptions)
    }
  } finally {
    await api.dispose()
    await example.close()
  }
})
