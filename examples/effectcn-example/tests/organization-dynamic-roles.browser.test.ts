import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const sessionPath = "/api/auth/get-session?disableRefresh=true"
const pagePath = (slug: string, tab: string) => `/organization/@${slug}/${tab}`

async function withFixture(
  dynamic: boolean,
  run: (
    site: Awaited<ReturnType<typeof startExampleSite>>,
    makePage: () => Promise<Page>,
    readOtp: () => string | undefined
  ) => Promise<void>
) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-dynamic-roles-"))
  try {
    let otp: string | undefined
    const options = {
      port: await availablePort(),
      database: "fixture",
      dev: true,
      inspect: false,
      enableOrganizationSettings: true,
      ...(dynamic && { enableOrganizationDynamicRoles: true as const }),
      captureVerificationOtp: (code: string) => {
        otp = code
      },
      viteCacheDir
    } as const
    const site = await startExampleSite(options)
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath
          ? { executablePath, args: ["--disable-background-networking"] }
          : {}
      )
      try {
        await run(
          site,
          async () => {
            const page = await browser.newPage({
              baseURL: site.origin,
              viewport: { width: 390, height: 844 }
            })
            page.setDefaultTimeout(3500)
            return page
          },
          () => otp
        )
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}

const send = (page: Page, origin: string, path: string, data: unknown) =>
  page.request.post(path, { data, headers: { Origin: origin } })

async function signUp(page: Page, origin: string, username: string) {
  const email = `${username}@example.test`
  const response = await send(page, origin, "/api/auth/sign-up/email", {
    email,
    username: username.replaceAll("-", "."),
    name: username,
    password: fixture.password
  })
  expect(response.status()).toBe(200)
  return email
}

async function create(page: Page, origin: string, slug: string) {
  const response = await send(page, origin, settings, {
    action: "create",
    slug,
    name: slug
  })
  expect(response.status()).toBe(200)
  const { activeOrganizationId } = (await response.json()) as {
    activeOrganizationId: string
  }
  return activeOrganizationId
}

async function headers(page: Page, origin: string) {
  return new Headers({
    Cookie: (await page.context().cookies(origin))
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ")
  })
}

async function snapshotSession(page: Page): Promise<unknown> {
  const response = await page.request.get(sessionPath)
  expect(response.status()).toBe(200)
  return response.json()
}

it(
  "preserves default-off Settings and People pages without a Roles entry or catalogue read",
  () =>
    withFixture(false, async ({ origin }, makePage) => {
      const page = await makePage()
      await signUp(page, origin, "roles-default")
      const slug = "roles-disabled"
      await create(page, origin, slug)
      const reads: string[] = []
      page.on("request", (req) => {
        if (new URL(req.url()).pathname.startsWith(`${settings}/dynamic-roles`))
          reads.push(req.url())
      })
      for (const tab of ["settings", "people"]) {
        expect((await page.goto(pagePath(slug, tab)))?.status()).toBe(200)
        const nav = page.getByRole("navigation", {
          name: "Organization",
          exact: true
        })
        await nav
          .getByRole("link", {
            name: tab === "settings" ? "Settings" : "People",
            exact: true
          })
          .waitFor()
        expect(
          await nav.getByRole("link", { name: "Roles", exact: true }).count()
        ).toBe(0)
      }
      expect((await page.request.get(pagePath(slug, "roles"))).status()).toBe(
        404
      )
      expect(reads).toStrictEqual([])
    }),
  45_000
)

const rolesLink = (page: Page) =>
  page
    .getByRole("navigation", { name: "Organization", exact: true })
    .getByRole("link", { name: "Roles", exact: true })
const table = (page: Page) => page.getByRole("table", { name: "Dynamic roles" })

it(
  "opens Roles by keyboard, scopes reads to two organizations, and discards rows on lost access",
  () =>
    withFixture(true, async (site, makePage, readOtp) => {
      const { origin } = site
      const owner = await makePage()
      const reader = await makePage()
      const openedSlug = "roles-opened"
      const activeSlug = "roles-active"
      await signUp(owner, origin, "roles-owner")
      const opened = await create(owner, origin, openedSlug)

      expect(
        (await owner.goto(pagePath(openedSlug, "settings")))?.status()
      ).toBe(200)
      const people = owner
        .getByRole("navigation", { name: "Organization", exact: true })
        .getByRole("link", { name: "People", exact: true })
      await people.focus()
      await owner.keyboard.press("Tab")
      expect(
        await rolesLink(owner).evaluate(
          (node) => node === document.activeElement
        )
      ).toBe(true)
      await owner.keyboard.press("Enter")
      await owner.waitForURL(pagePath(openedSlug, "roles"))
      await owner
        .getByRole("status")
        .filter({ hasText: "No dynamic roles yet." })
        .waitFor()
      expect(await rolesLink(owner).getAttribute("aria-current")).toBe("page")

      const email = await signUp(reader, origin, "roles-reader")
      const active = await create(reader, origin, activeSlug)
      expect(
        (
          await send(
            reader,
            origin,
            "/api/auth/email-otp/send-verification-otp",
            { email, type: "email-verification" }
          )
        ).status()
      ).toBe(200)
      const otp = readOtp()
      if (!otp) throw new Error("Missing fixture verification OTP")
      expect(
        (
          await send(reader, origin, "/api/auth/email-otp/verify-email", {
            email,
            otp
          })
        ).status()
      ).toBe(200)
      const invited = await send(
        owner,
        origin,
        `${settings}/people/${opened}`,
        { email }
      )
      expect(invited.status()).toBe(200)
      const { invitation } = (await invited.json()) as {
        invitation: { id: string }
      }
      expect(
        (
          await send(reader, origin, `${settings}/user-invitations/accept`, {
            invitationId: invitation.id
          })
        ).status()
      ).toBe(200)
      expect(
        (
          await send(reader, origin, settings, {
            action: "switch",
            organizationId: active
          })
        ).status()
      ).toBe(200)

      const seed = site.organizationDynamicRoleFixture
      if (!seed) throw new Error("Missing fixture-only provider seeding")
      await seed.createOrgRole({
        headers: await headers(owner, origin),
        body: {
          organizationId: opened,
          role: "reporting",
          permission: { invitation: ["create", "cancel"] }
        }
      })
      await seed.createOrgRole({
        headers: await headers(reader, origin),
        body: {
          organizationId: active,
          role: "billing",
          permission: { ac: ["read"] }
        }
      })
      const before = await snapshotSession(reader)
      expect(before).toMatchObject({
        session: { activeOrganizationId: active }
      })

      const endpoint = (id: string) => `${settings}/dynamic-roles/${id}`
      const calls: string[] = []
      reader.on("request", (req) => {
        const { pathname } = new URL(req.url())
        if (pathname.startsWith(`${settings}/dynamic-roles`))
          calls.push(`${req.method()} ${pathname}`)
        if (req.method() === "POST") calls.push(`UNEXPECTED POST ${pathname}`)
      })
      const latency = Promise.withResolvers<undefined>()
      await reader.route(
        `**${endpoint(opened)}`,
        async (route) => {
          await latency.promise
          await route.continue()
        },
        { times: 1 }
      )
      try {
        expect(
          (await reader.goto(pagePath(openedSlug, "roles")))?.status()
        ).toBe(200)
        await reader
          .getByRole("status")
          .filter({ hasText: "Loading dynamic roles…" })
          .waitFor()
        expect(await table(reader).count()).toBe(0)
      } finally {
        latency.resolve(undefined)
      }
      await table(reader)
        .getByRole("rowheader", { name: "reporting" })
        .waitFor()
      expect(
        await table(reader).getByRole("cell").allTextContents()
      ).toStrictEqual(["2"])
      expect(
        await table(reader).getByRole("rowheader").allTextContents()
      ).toStrictEqual(["reporting"])
      expect(
        await reader
          .getByRole("button", { name: /create role|edit role|delete role/iu })
          .count()
      ).toBe(0)
      expect(
        await reader.getByText("invitation", { exact: true }).count()
      ).toBe(0)
      expect((await reader.goto(pagePath(activeSlug, "roles")))?.status()).toBe(
        200
      )
      await table(reader).getByRole("rowheader", { name: "billing" }).waitFor()
      expect(
        await table(reader).getByRole("rowheader").allTextContents()
      ).toStrictEqual(["billing"])
      expect(
        await table(reader).getByRole("cell").allTextContents()
      ).toStrictEqual(["1"])
      expect((await reader.goto(pagePath(openedSlug, "roles")))?.status()).toBe(
        200
      )
      await table(reader)
        .getByRole("rowheader", { name: "reporting" })
        .waitFor()
      expect(await snapshotSession(reader)).toStrictEqual(before)

      const refresh = reader.getByRole("button", {
        name: "Refresh roles",
        exact: true
      })
      await reader.route(
        `**${endpoint(opened)}`,
        (route) => route.fulfill({ status: 503 }),
        { times: 1 }
      )
      await refresh.press("Enter")
      await reader
        .getByRole("alert")
        .filter({ hasText: "Could not load dynamic roles." })
        .waitFor()
      expect(await table(reader).count()).toBe(0)
      expect(
        await refresh.evaluate((node) => node === document.activeElement)
      ).toBe(true)
      await reader.keyboard.press("Enter")
      await table(reader)
        .getByRole("rowheader", { name: "reporting" })
        .waitFor()

      expect(
        (
          await send(
            reader,
            origin,
            `${settings}/lifecycle/${opened}/leave`,
            {}
          )
        ).status()
      ).toBe(200)
      await refresh.press("Enter")
      await reader
        .getByRole("alert")
        .filter({
          hasText:
            "You do not have access to dynamic roles for this organization."
        })
        .waitFor()
      expect(await table(reader).count()).toBe(0)
      expect(
        (await reader.request.get(pagePath(openedSlug, "roles"))).status()
      ).toBe(404)
      expect(await snapshotSession(reader)).toStrictEqual(before)
      expect(calls).toStrictEqual(
        [opened, active, opened, opened, opened, opened].map(
          (id) => `GET ${endpoint(id)}`
        )
      )
    }),
  60_000
)
