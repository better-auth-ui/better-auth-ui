import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { organization } from "better-auth/plugins"
import { DatabaseSync } from "node:sqlite"
import sharp from "sharp"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createFixtureOrganizationProfile } from "../server/organization-profile.ts"
import { createFixtureOrganizationSettings } from "../server/organization-settings.ts"
import { resolveOrganizationRoutes } from "../src/organization-route-config.ts"
import { animatedLogoFiles } from "./organization-profile-raster-fixture.ts"

const settings = "/api/auth/organization-settings"
const profile = (id: string) => `${settings}/profile/${id}`
const page = (slug: string) => `/organization/@${slug}/settings`
const raster = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#4285f4" } })
const rasterUrl = async (width: number, height: number) =>
  `data:image/jpeg;base64,${(await raster(width, height).jpeg().toBuffer()).toString("base64")}`

async function confirmLogo(
  response: Response,
  identity: Identity,
  side: number,
  format: "png" | "webp" | "jpeg" = "png",
  channels = 3
) {
  expectPrivate(response, 200)
  const body: unknown = await response.json()
  const prefix = `data:image/${format};base64,`
  expect(body).toStrictEqual({
    ...identity,
    logo: expect.stringContaining(prefix),
    canUpdate: true
  })
  if (
    !body ||
    typeof body !== "object" ||
    !("logo" in body) ||
    typeof body.logo !== "string"
  )
    throw new Error("Missing confirmed logo")
  const { logo } = body
  expect(logo.startsWith(prefix)).toBe(true)
  const image = sharp(Buffer.from(logo.slice(prefix.length), "base64"))
  expect((await image.metadata()).format).toBe(format)
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
  expect(info).toMatchObject({ width: side, height: side, channels })
  expect(data).toHaveLength(side * side * channels)
  return logo
}
const shell = () => Promise.resolve('<main id="app"></main>')

type CallOptions = {
  body?: unknown
  raw?: string
  headers?: HeadersInit
  omitOrigin?: true
  method?: string
}

function browser(origin: string) {
  let cookie: string | undefined
  return async (path: string, options: CallOptions = {}) => {
    const headers = new Headers(options.headers)
    if (cookie) headers.set("Cookie", cookie)
    const body =
      options.raw ??
      (options.body === undefined ? undefined : JSON.stringify(options.body))
    if (body !== undefined) {
      if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/json")
      if (!options.omitOrigin && !headers.has("Origin"))
        headers.set("Origin", origin)
    }
    const response = await fetch(`${origin}${path}`, {
      headers,
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      ...(body !== undefined && { body }),
      redirect: "manual"
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length > 0)
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    return response
  }
}

type Browser = ReturnType<typeof browser>
type Identity = { id: string; name: string; slug: string }

function expectPrivate(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
}

async function expectJson(response: Response, status: number, value: unknown) {
  expectPrivate(response, status)
  expect(await response.json()).toStrictEqual(value)
}

async function signup(call: Browser, username: string) {
  const response = await call("/api/auth/sign-up/email", {
    body: {
      email: `${username}@example.test`,
      username,
      name: username,
      password: fixture.password
    }
  })
  expect(response.ok).toBe(true)
  await response.body?.cancel()
}

async function create(call: Browser, slug: string, name: string) {
  const response = await call(settings, {
    body: { action: "create", slug, name }
  })
  expectPrivate(response, 200)
  const { organizations, activeOrganizationId } = (await response.json()) as {
    organizations: Identity[]
    activeOrganizationId: string
  }
  const created = organizations.find((row) => row.slug === slug)
  expect(created).toStrictEqual({ id: activeOrganizationId, name, slug })
  if (!created) throw new Error("Organization was not created")
  return created
}

function fixtureServer() {
  return startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    renderOrganizationDocument: shell
  })
}

test("updates and confirms the page-bound profile and logo without changing the active organization", async () => {
  const server = await fixtureServer()
  try {
    const owner = browser(server.origin)
    await signup(owner, "profile.owner")
    const opened = await create(owner, "opened", "Opened")
    const active = await create(owner, "selected", "Selected")
    const html = await owner(page(opened.slug))
    expectPrivate(html, 200)
    const encoded = /data-organization-context="([^"]+)"/u.exec(
      await html.text()
    )?.[1]
    expect(encoded).toBe(encodeURIComponent(JSON.stringify(opened)))
    const path = profile(opened.id)
    const initial = { ...opened, logo: null, canUpdate: true }
    await expectJson(await owner(path), 200, initial)
    const named = { ...initial, name: "Renamed" }
    await expectJson(
      await owner(path, { body: { action: "update", name: " Renamed " } }),
      200,
      named
    )
    const renamed = { ...named, slug: "renamed" }
    await expectJson(
      await owner(path, {
        body: { action: "update", name: "Renamed", slug: "renamed" }
      }),
      200,
      renamed
    )
    const oldPage = await owner(page(opened.slug))
    expectPrivate(oldPage, 404)
    expect(await oldPage.text()).toBe("")
    const nextPage = await owner(page(renamed.slug))
    expectPrivate(nextPage, 200)
    expect(await nextPage.text()).toContain(
      encodeURIComponent(
        JSON.stringify({
          id: opened.id,
          name: renamed.name,
          slug: renamed.slug
        })
      )
    )
    const { id, name, slug } = renamed
    const identity = { id, name, slug }
    const small = await rasterUrl(48, 32)
    const firstLogo = await confirmLogo(
      await owner(path, { body: { action: "logo", logo: small } }),
      identity,
      32
    )
    await expectJson(await owner(path), 200, { ...renamed, logo: firstLogo })
    const large = await rasterUrl(512, 400)
    const logo = await confirmLogo(
      await owner(path, { body: { action: "logo", logo: large } }),
      identity,
      256
    )
    expect(logo).not.toBe(firstLogo)
    await expectJson(await owner(path), 200, { ...renamed, logo })
    await expectJson(await owner(settings), 200, {
      organizations: [{ ...identity, logo }, active],
      activeOrganizationId: active.id
    })
    const withLogoPage = await owner(page(renamed.slug))
    expectPrivate(withLogoPage, 200)
    expect(await withLogoPage.text()).toContain(
      encodeURIComponent(JSON.stringify({ ...identity, logo }))
    )
    await expectJson(
      await owner(path, { body: { action: "logo", logo: null } }),
      200,
      renamed
    )
    await expectJson(await owner(path), 200, renamed)
    await expectJson(await owner(profile(active.id)), 200, {
      ...active,
      logo: null,
      canUpdate: true
    })
    await expectJson(await owner(settings), 200, {
      organizations: [
        { id: opened.id, name: renamed.name, slug: renamed.slug },
        active
      ],
      activeOrganizationId: active.id
    })
  } finally {
    await server.close()
  }
})

test.each(["webp", "jpg", "inherit"] as const)(
  "only trusted configuration selects %s for new writes and preserves the opened organization's permissions and stored logos",
  async (format) => {
    const database = new DatabaseSync(":memory:")
    try {
      const origin = "http://127.0.0.1:9191"
      const options = {
        database,
        baseURL: origin,
        secret: "synthetic-test-only-secret-505c64818c7f",
        emailAndPassword: { enabled: true },
        plugins: [organization()]
      }
      const { runMigrations } = await getMigrations(options)
      await runMigrations()
      const { api } = betterAuth(options)
      const identity = async (name: string) => {
        const { response, headers } = await api.signUpEmail({
          body: {
            name,
            email: `${name}@example.test`,
            password: fixture.password
          },
          returnHeaders: true
        })
        const cookie = headers
          .getSetCookie()
          .map((value) => value.split(";", 1)[0])
          .join("; ")
        return {
          headers: new Headers({ Cookie: cookie }),
          id: response.user.id
        }
      }
      const owner = await identity("profile-owner")
      const member = await identity("profile-member")
      const shared = await api.createOrganization({
        headers: owner.headers,
        body: { name: "Shared", slug: "shared" }
      })
      const active = await api.createOrganization({
        headers: member.headers,
        body: { name: "Active", slug: "active" }
      })
      await api.addMember({
        body: { organizationId: shared.id, userId: member.id, role: "member" }
      })
      const ownerActive = await api.createOrganization({
        headers: owner.headers,
        body: { name: "Legacy PNG", slug: "legacy" }
      })
      const legacy = {
        id: ownerActive.id,
        name: ownerActive.name,
        slug: ownerActive.slug
      }
      const readSession = (headers: Headers) =>
        api.getSession({
          headers,
          query: { disableCookieCache: true, disableRefresh: true }
        })
      const defaultProfile = createFixtureOrganizationProfile({
        provider: api,
        readSession
      })
      const webpProfile = createFixtureOrganizationProfile({
        provider: api,
        readSession,
        organizationLogoFormat: "webp"
      })
      const callProfile =
        (handle: typeof defaultProfile) =>
        (headers: Headers, id: string, body?: unknown) =>
          handle(
            new Request(
              `${origin}${profile(id)}`,
              body === undefined
                ? undefined
                : {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body)
                  }
            ),
            { exact: true, sameSite: true, sessionHeaders: headers }
          )
      const call = callProfile(
        createFixtureOrganizationProfile({
          provider: api,
          readSession,
          organizationLogoFormat: format
        })
      )
      const callDefault = callProfile(defaultProfile)
      const opened = { id: shared.id, name: shared.name, slug: shared.slug }
      const projection = { ...opened, logo: null }
      await expectJson(await call(member.headers, shared.id), 200, {
        ...projection,
        canUpdate: false
      })
      for (const body of [
        { action: "update", name: "Denied", slug: "not-updated" },
        { action: "logo", logo: await rasterUrl(2, 2) }
      ]) {
        await expectJson(await call(member.headers, shared.id, body), 403, {
          code: "FORBIDDEN"
        })
      }
      await expectJson(await call(member.headers, shared.id), 200, {
        ...projection,
        canUpdate: false
      })
      await expectJson(await call(owner.headers, shared.id), 200, {
        ...projection,
        canUpdate: true
      })
      await expectJson(await call(member.headers, active.id), 200, {
        id: active.id,
        name: active.name,
        slug: active.slug,
        logo: null,
        canUpdate: true
      })
      expect(await readSession(member.headers)).toMatchObject({
        session: { activeOrganizationId: active.id }
      })

      const small = { action: "logo", logo: await rasterUrl(48, 32) }
      const legacyLogo = await confirmLogo(
        await callDefault(owner.headers, legacy.id, small),
        legacy,
        32
      )
      const png = await confirmLogo(
        await callDefault(owner.headers, opened.id, small),
        opened,
        32
      )
      await expectJson(await call(owner.headers, opened.id), 200, {
        ...opened,
        logo: png,
        canUpdate: true
      })

      const transparent = await sharp({
        create: {
          width: 512,
          height: 400,
          channels: 4,
          background: format === "jpg" ? "#4285f400" : "#4285f480"
        }
      })
        .png()
        .toBuffer()
      const large = {
        action: "logo",
        logo: `data:image/png;base64,${transparent.toString("base64")}`
      }
      if (format === "jpg") {
        const webp = await confirmLogo(
          await callProfile(webpProfile)(owner.headers, opened.id, large),
          opened,
          256,
          "webp",
          4
        )
        await expectJson(await call(owner.headers, opened.id), 200, {
          ...opened,
          logo: webp,
          canUpdate: true
        })
      }
      const checkInheritedFormats = async () => {
        const jpeg = await confirmLogo(
          await call(owner.headers, opened.id, small),
          opened,
          32,
          "jpeg"
        )
        expect(jpeg).not.toBe(small.logo)
        const inputWebp = (await raster(20, 16).webp().toBuffer()).toString(
          "base64"
        )
        const webp = await confirmLogo(
          await call(owner.headers, opened.id, {
            action: "logo",
            logo: `data:image/webp;base64,${inputWebp}`
          }),
          opened,
          16,
          "webp"
        )
        expect(webp).not.toBe(`data:image/webp;base64,${inputWebp}`)
        await expectJson(await callDefault(owner.headers, opened.id), 200, {
          ...opened,
          logo: webp,
          canUpdate: true
        })
      }
      if (format === "inherit") await checkInheritedFormats()
      const outputFormat = {
        jpg: "jpeg",
        webp: "webp",
        inherit: "png"
      } as const
      const logo = await confirmLogo(
        await call(owner.headers, opened.id, large),
        opened,
        256,
        outputFormat[format],
        format === "jpg" ? 3 : 4
      )
      const jpegPixels =
        format === "jpg"
          ? await sharp(
              Buffer.from(
                logo.slice("data:image/jpeg;base64,".length),
                "base64"
              )
            )
              .raw()
              .toBuffer()
          : undefined
      expect(jpegPixels?.every((channel) => channel === 0)).toBe(
        format === "jpg" ? true : undefined
      )
      const saved = { ...opened, logo, canUpdate: true }
      for (const rejected of [
        { ...small, extension: "png" },
        ...(format === "inherit"
          ? [
              {
                ...small,
                logo: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
              },
              {
                ...small,
                logo: "data:image/svg+xml;base64,PHN2Zy8+"
              },
              ...(await animatedLogoFiles()).map(({ mimeType, buffer }) => ({
                action: "logo",
                logo: `data:${mimeType};base64,${buffer.toString("base64")}`
              }))
            ]
          : []),
        { ...small, logo: small.logo.replace("image/jpeg", "image/webp") },
        { ...small, logo: small.logo.slice(0, -20) },
        { ...small, logo: await rasterUrl(1025, 1025) },
        { ...small, logo: `data:image/webp;base64,${"A".repeat(420_000)}` },
        { ...small, logo: "https://example.test/logo.webp" }
      ]) {
        await expectJson(await call(owner.headers, opened.id, rejected), 400, {
          code: "INVALID_INPUT"
        })
        await expectJson(
          await callDefault(owner.headers, opened.id),
          200,
          saved
        )
      }

      const routes = resolveOrganizationRoutes()
      const settingsHandler = createFixtureOrganizationSettings({
        routes,
        renderDocument: shell,
        provider: {
          readSession,
          list: (headers) => api.listOrganizations({ headers }),
          create: (headers, body) => api.createOrganization({ headers, body }),
          activate: (headers, organizationId) =>
            api.setActiveOrganization({ headers, body: { organizationId } })
        }
      })
      const ownerChecks = {
        exact: true,
        sameSite: true,
        sessionHeaders: owner.headers
      }
      await expectJson(
        await settingsHandler.api(
          new Request(`${origin}${settings}`),
          ownerChecks
        ),
        200,
        {
          organizations: [
            { ...legacy, logo: legacyLogo },
            { ...opened, logo }
          ],
          activeOrganizationId: legacy.id
        }
      )
      const openedPage = page(opened.slug)
      const response = await settingsHandler.page(openedPage, {
        route: routes.read(openedPage),
        admitted: true,
        sessionHeaders: owner.headers
      })
      expectPrivate(response, 200)
      const encoded = /data-organization-context="([^"]+)"/u.exec(
        await response.text()
      )?.[1]
      expect(encoded).toBe(
        encodeURIComponent(JSON.stringify({ ...opened, logo }))
      )

      await expectJson(
        await call(owner.headers, opened.id, { action: "logo", logo: null }),
        200,
        { ...projection, canUpdate: true }
      )
      await expectJson(await callDefault(owner.headers, opened.id), 200, {
        ...projection,
        canUpdate: true
      })
    } finally {
      database.close()
    }
  }
)

test("rejects unrelated owners, conflicts, unsafe logos, oversized requests and non-exact browser intent without mutation", async () => {
  const server = await fixtureServer()
  try {
    const alice = browser(server.origin)
    const bob = browser(server.origin)
    const guest = browser(server.origin)
    await signup(alice, "alice.profile")
    await signup(bob, "bob.profile")
    const own = await create(alice, "alice-profile", "Alice")
    const other = await create(bob, "bob-profile", "Bob")
    const path = profile(own.id)
    const update = { action: "update", name: "Never stored" }
    const image = await rasterUrl(2, 2)
    const logo = { action: "logo", logo: image }
    await expectJson(await guest(path), 401, { code: "UNAUTHENTICATED" })
    await expectJson(await guest(path, { body: update }), 401, {
      code: "UNAUTHENTICATED"
    })
    for (const options of [{}, { body: update }, { body: logo }]) {
      await expectJson(await bob(path, options), 404, { code: "NOT_FOUND" })
    }
    await expectJson(await alice(profile("nonexistent")), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(
      await alice(path, { body: { ...update, slug: other.slug } }),
      409,
      { code: "SLUG_UNAVAILABLE" }
    )
    for (const invalidPath of [
      `${path}? ignored`,
      `${path}?`,
      `${path}/`,
      `${path}/extra`,
      `${settings}/profile`,
      `${settings}/profile/%61`,
      `${settings}/profile/${"a".repeat(129)}`
    ]) {
      await expectJson(await alice(invalidPath), 404, { code: "NOT_FOUND" })
    }
    await expectJson(await alice(path, { method: "PUT" }), 404, {
      code: "NOT_FOUND"
    })
    for (const options of [
      { headers: { Origin: "null" } },
      { headers: { Origin: "http://127.0.0.1:1" } },
      { headers: { "Sec-Fetch-Site": "same-site" } },
      { body: update, headers: { "Sec-Fetch-Site": "cross-site" } },
      { body: update, omitOrigin: true as const }
    ]) {
      await expectJson(await alice(path, options), 403, { code: "FORBIDDEN" })
    }
    for (const body of [
      { ...update, organizationId: other.id },
      { ...update, slug: "../other" },
      { ...update, slug: "a".repeat(65) },
      { ...update, name: " " },
      { ...update, name: "a".repeat(101) },
      { ...logo, name: "Mixed action" },
      { ...logo, logo: "https://example.test/logo.png" },
      { ...logo, logo: "data:image/svg+xml;base64,PHN2Zz4=" },
      { ...logo, logo: "data:image/png;base64,AAAA" },
      { ...logo, logo: image.replace("image/jpeg", "image/png") },
      { ...logo, logo: image.slice(0, -20) },
      { ...logo, logo: await rasterUrl(1025, 1025) },
      { ...logo, logo: `data:image/png;base64,${"A".repeat(420_000)}` }
    ]) {
      await expectJson(await alice(path, { body }), 400, {
        code: "INVALID_INPUT"
      })
    }
    for (const options of [
      { raw: "{" },
      { raw: " ".repeat(422_049) },
      { body: update, headers: { "Content-Type": "text/plain" } }
    ]) {
      await expectJson(await alice(path, options), 400, {
        code: "INVALID_INPUT"
      })
    }
    await expectJson(await alice(path), 200, {
      ...own,
      logo: null,
      canUpdate: true
    })
    await expectJson(await alice(settings), 200, {
      organizations: [own],
      activeOrganizationId: own.id
    })
    await expectJson(await bob(profile(other.id)), 200, {
      ...other,
      logo: null,
      canUpdate: true
    })
    const bobSettings = await bob(settings)
    expectPrivate(bobSettings, 200)
    expect(await bobSettings.json()).toStrictEqual({
      organizations: [other],
      activeOrganizationId: other.id
    })
  } finally {
    await server.close()
  }
})
