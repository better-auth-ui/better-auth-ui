import { Option, Schema } from "effect"
import { request } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const user = Schema.Struct({
  id: Schema.NonEmptyString,
  email: Schema.String,
  isAnonymous: Schema.Boolean
})
const authResult = Schema.decodeUnknownOption(Schema.Struct({ user }))
const sessionResult = Schema.decodeUnknownOption(
  Schema.Struct({
    user,
    session: Schema.Struct({
      id: Schema.NonEmptyString,
      userId: Schema.NonEmptyString
    })
  })
)

const endpoint = "/api/auth/sign-in/anonymous"
const fresh = "/api/auth/get-session?disableCookieCache=true"
const renderAuthDocument = () => Promise.resolve('<main id="app"></main>')

it.each([false, undefined] as const)(
  "keeps anonymous unavailable when not registered (%s)",
  async (disabled) => {
    const example = await startExample({
      port: 0,
      database: "fixture",
      renderAuthDocument,
      ...(disabled === false && { anonymousOptions: false })
    })
    const api = await request.newContext({
      baseURL: example.origin,
      extraHTTPHeaders: { Origin: example.origin }
    })
    try {
      expect((await api.post(endpoint, { data: {} })).status()).toBe(404)
      expect(await (await api.get("/auth/sign-in")).text()).not.toContain(
        "data-anonymous-plugin="
      )
      expect(Object.is(await (await api.get(fresh)).json(), null)).toBe(true)
    } finally {
      await api.dispose()
      await example.close()
    }
  }
)

it.each(["new", "existing"] as const)(
  "checks the guest and subsequent %s account against SQLite sessions",
  async (kind) => {
    const anonymousOptions = {
      localization: { continueAsGuest: "Guest's <action>" }
    }
    const example = await startExample({
      port: 0,
      database: "fixture",
      anonymousOptions,
      renderAuthDocument
    })
    const api = await request.newContext({ baseURL: example.origin })
    const headers = { Origin: example.origin }
    const owner =
      kind === "existing"
        ? await request.newContext({
            baseURL: example.origin,
            extraHTTPHeaders: headers
          })
        : undefined
    try {
      const ownerBefore =
        owner &&
        Option.getOrThrow(
          authResult(
            await (
              await owner.post("/api/auth/sign-in/email", {
                data: { email: fixture.email, password: fixture.password }
              })
            ).json()
          )
        ).user
      for (const path of ["/auth/sign-in", "/auth/sign-up"]) {
        const page = await api.get(path)
        expect(
          JSON.parse(
            /data-anonymous-plugin='([^']+)'/u.exec(await page.text())?.[1] ??
              "null"
          )
        ).toStrictEqual(anonymousOptions)
      }
      expect((await api.get(endpoint)).status()).toBe(404)
      expect(
        (await api.post(`${endpoint}?extra`, { headers, data: {} })).status()
      ).toBe(404)
      for (const foreign of [
        {},
        { Origin: "http://foreign.example.test" },
        { ...headers, "Sec-Fetch-Site": "cross-site" }
      ]) {
        expect(
          (await api.post(endpoint, { headers: foreign, data: {} })).status()
        ).toBe(403)
      }
      expect(Object.is(await (await api.get(fresh)).json(), null)).toBe(true)
      const created = await api.post(endpoint, { headers, data: {} })
      expect(created.status()).toBe(200)
      expect(created.headers()["cache-control"]).toBe("no-store")
      const guest = Option.getOrThrow(authResult(await created.json()))
      const session = Option.getOrThrow(
        sessionResult(await (await api.get(fresh)).json())
      )
      expect(
        typeof guest.user.id === "string" &&
          guest.user.id.length > 0 &&
          session.user.id === guest.user.id &&
          session.session.userId === guest.user.id &&
          session.user.isAnonymous
      ).toBe(true)
      expect((await api.post(endpoint, { headers, data: {} })).ok()).toBe(false)
      const retained = Option.getOrThrow(
        sessionResult(await (await api.get(fresh)).json())
      )
      expect(Object.is(retained.session.id, session.session.id)).toBe(true)
      const email = kind === "new" ? "new@example.test" : fixture.email
      const account = await api.post(
        kind === "new" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email",
        { headers, data: { ...fixture, username: "new.fixture", email } }
      )
      expect(account.status()).toBe(200)
      const signedIn = Option.getOrThrow(authResult(await account.json()))
      const current = Option.getOrThrow(
        sessionResult(await (await api.get(fresh)).json())
      )
      expect(
        current.user.id !== guest.user.id &&
          current.user.id === signedIn.user.id &&
          current.session.userId === current.user.id &&
          current.user.email === email &&
          !current.user.isAnonymous
      ).toBe(true)
      const originalSession =
        owner &&
        Option.getOrThrow(sessionResult(await (await owner.get(fresh)).json()))
      expect(ownerBefore?.id).toBe(
        kind === "existing" ? current.user.id : undefined
      )
      expect(originalSession?.session.userId).toBe(ownerBefore?.id)
      expect(originalSession?.user.isAnonymous).toBe(
        kind === "existing" ? false : undefined
      )
    } finally {
      await owner?.dispose()
      await api.dispose()
      await example.close()
    }
  }
)
