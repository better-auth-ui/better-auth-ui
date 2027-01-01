import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { createServer } from "vite"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const endpoint = "/api/auth/organization-settings"
const invite = "Invite member"
const inviteButton = (page: Page, roster: "Members" | "Invitations") =>
  page
    .getByRole("region", { name: roster, exact: true })
    .getByRole("button", { name: invite, exact: true })
const inviteDialog = (page: Page) =>
  page.getByRole("dialog", { name: invite, exact: true })

async function browserPage() {
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(5000)
  return page
}

async function cacheDirectory() {
  const cache = await mkdtemp(join(tmpdir(), "effectcn-invite-role-"))
  onTestFinished(() => rm(cache, { recursive: true, force: true }))
  return cache
}

it("uses the opened roster's role capability and preserves a rejected choice without retrying", async () => {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    exposeOrganizationInvitationRoles: true,
    viteCacheDir: await cacheDirectory()
  })
  onTestFinished(() => site.close())
  const page = await browserPage()
  const headers = { Origin: site.origin }
  const settings = `${site.origin}${endpoint}`
  const signedIn = await page.request.post(
    `${site.origin}/api/auth/sign-in/email`,
    {
      headers,
      data: { email: fixture.email, password: fixture.password }
    }
  )
  expect(signedIn.status()).toBe(200)
  const create = async (slug: string) => {
    const response = await page.request.post(settings, {
      headers,
      data: { action: "create", name: slug, slug }
    })
    expect(response.status()).toBe(200)
    const { activeOrganizationId } = (await response.json()) as {
      activeOrganizationId: string
    }
    return `${settings}/people/${activeOrganizationId}`
  }
  const north = await create("north-roles")
  const south = await create("south-roles")
  const read = async (url: string) => {
    const response = await page.request.get(url)
    expect(response.status()).toBe(200)
    return (await response.json()) as {
      invitations: unknown[]
      assignableRoles: string[]
    }
  }
  expect((await read(north)).assignableRoles).toStrictEqual([
    "owner",
    "admin",
    "member"
  ])
  let deny = true
  const posts: unknown[] = []
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().startsWith(`${settings}/people/`)
    ) {
      posts.push({ url: request.url(), body: request.postDataJSON() })
    }
  })
  await page.route(north, (route) => {
    if (route.request().method() === "POST" && deny) {
      return route.fulfill({ status: 403, json: { code: "FORBIDDEN" } })
    }
    return route.continue()
  })
  // A different opened-org response must replace the North capability, not merge with it.
  await page.route(south, async (route) => {
    const response = await route.fetch()
    const snapshot: unknown = await response.json()
    if (!snapshot || typeof snapshot !== "object")
      throw new Error("Missing South snapshot")
    await route.fulfill({
      response,
      json: { ...snapshot, assignableRoles: ["admin"] }
    })
  })
  await page.goto(`${site.origin}/organization/@north-roles/people`)
  const opener = inviteButton(page, "Members")
  await opener.press("Enter")
  const dialog = inviteDialog(page)
  const email = dialog.getByLabel("Email", { exact: true })
  const role = dialog.getByRole("combobox", { name: "Role", exact: true })
  const submit = dialog.getByRole("button", { name: invite, exact: true })
  await email.waitFor()
  await page.keyboard.press("Tab")
  expect(await role.evaluate((element) => element.matches(":focus"))).toBe(true)
  expect(await role.inputValue()).toBe("member")
  expect(await role.getByRole("option").allTextContents()).toStrictEqual([
    "Select a role",
    "Owner",
    "Admin",
    "Member"
  ])
  await page.keyboard.press("ArrowUp")
  expect(await role.inputValue()).toBe("admin")
  const guest = "role-guest@example.test"
  await email.fill(guest)
  await submit.click()
  const denied = dialog.getByRole("alert")
  await denied.waitFor()
  expect(await denied.textContent()).toBe(
    "You do not have permission to invite members."
  )
  expect(await role.inputValue()).toBe("admin")
  expect(await email.inputValue()).toBe(guest)
  expect(posts).toStrictEqual([
    { url: north, body: { email: guest, selectedRole: "admin" } }
  ])
  expect((await read(north)).invitations).toStrictEqual([])
  expect(
    await page.getByText("Invitation created", { exact: true }).count()
  ).toBe(0)

  deny = false
  await submit.click()
  await dialog.waitFor({ state: "hidden" })
  await page.getByText("Invitation created", { exact: true }).waitFor()
  const row = page.getByRole("row").filter({ hasText: guest })
  expect(
    await row.getByRole("cell", { name: "Admin", exact: true }).count()
  ).toBe(1)
  expect(posts).toStrictEqual(
    Array.from({ length: 2 }, () => ({
      url: north,
      body: { email: guest, selectedRole: "admin" }
    }))
  )
  expect((await read(north)).invitations).toStrictEqual([
    expect.objectContaining({ email: guest, role: "admin" })
  ])
  expect((await read(south)).invitations).toStrictEqual([])

  await opener.click()
  await email.fill("unsent@example.test")
  await dialog
    .getByRole("button", { name: "Close", exact: true })
    .press("Enter")
  await dialog.waitFor({ state: "hidden" })
  expect(await opener.evaluate((element) => element.matches(":focus"))).toBe(
    true
  )
  await opener.click()
  expect(await email.inputValue()).toBe("")
  await email.fill("north-only@example.test")
  await page.goto(`${site.origin}/organization/@south-roles/people`)
  await inviteButton(page, "Invitations").click()
  expect(await email.inputValue()).toBe("")
  expect(await role.inputValue()).toBe("admin")
  expect(await role.getByRole("option").allTextContents()).toStrictEqual([
    "Select a role",
    "Admin"
  ])
  expect(posts).toHaveLength(2)
}, 60_000)

it("keeps standalone legacy email-only and blocks an open role draft when its capability changes", async () => {
  const entry = "/standalone-invite-test.ts"
  const virtual = `\0${entry}`
  const server = await createServer({
    configFile: false,
    envDir: false,
    cacheDir: await cacheDirectory(),
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: "standalone-invite-test",
        resolveId: (id) => (id === entry ? virtual : undefined),
        load: (id) =>
          id === virtual
            ? `
        import { Effect } from "effect";
        import { BrowserHost } from "effect/ui/html";
        import { InviteMemberDialog } from "/src/components/auth/organization/invite-member-dialog.ts";
        import { organizationPeopleLayer } from "/src/components/auth/organization/people-live.ts";
        Effect.gen(function* () {
          const root = yield* BrowserHost.mountEffect(InviteMemberDialog, { organizationId: "standalone" }, document.querySelector("main"), { head: false });
          document.addEventListener("invite-test-props", (event) => root.setProps(event.detail));
          return yield* Effect.never;
        }).pipe(Effect.provide(organizationPeopleLayer()), Effect.scoped, Effect.runFork);
      `
            : undefined,
        configureServer: ({ middlewares }) => {
          middlewares.use((request, response, next) => {
            if (request.url !== "/") {
              next()
              return
            }
            response.setHeader("Content-Type", "text/html")
            response.end(
              `<main></main><script type="module" src="${entry}"></script>`
            )
          })
        }
      }
    ]
  })
  onTestFinished(() => server.close())
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === "string")
    throw new Error("Expected a local Vite server")
  const origin = `http://127.0.0.1:${address.port}`
  const page = await browserPage()
  const posts: unknown[] = []
  const guest = "standalone@example.test"
  await page.route(`${origin}${endpoint}/people/standalone`, async (route) => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({
      json: {
        organizationId: "standalone",
        invitation: {
          id: "invite-standalone",
          email: guest,
          role: "member",
          status: "pending",
          createdAt: "2026-01-01T00:00:00Z"
        }
      }
    })
  })
  await page.goto(origin)
  await page.getByRole("button", { name: invite, exact: true }).click()
  const dialog = inviteDialog(page)
  expect(await dialog.getByRole("combobox").count()).toBe(0)
  expect(await dialog.getByText("Member", { exact: true }).count()).toBe(1)
  await dialog.getByLabel("Email", { exact: true }).fill(guest)
  await dialog.getByRole("button", { name: invite, exact: true }).click()
  await page.getByText("Invitation created", { exact: true }).waitFor()
  expect(posts).toStrictEqual([{ email: guest }])

  const setProps = (organizationId: string, assignableRoles: string[]) =>
    page.evaluate(
      (detail) => {
        document.dispatchEvent(new CustomEvent("invite-test-props", { detail }))
      },
      { organizationId, assignableRoles }
    )
  await setProps("standalone", ["admin", "member"])
  const opener = page.getByRole("button", { name: invite, exact: true })
  await opener.click()
  const role = dialog.getByRole("combobox", { name: "Role", exact: true })
  const email = dialog.getByLabel("Email", { exact: true })
  await role.selectOption("admin")
  const draft = "switching@example.test"
  await email.fill(draft)
  await setProps("standalone", ["member"])
  await expect.poll(() => role.inputValue()).toBe("")
  expect(await email.inputValue()).toBe(draft)
  expect(
    await dialog.getByRole("button", { name: invite, exact: true }).isDisabled()
  ).toBe(true)
  await dialog.getByRole("form").dispatchEvent("submit")
  await setProps("other", ["owner"])
  await dialog.waitFor({ state: "hidden" })
  await opener.click()
  expect(await email.inputValue()).toBe("")
  expect(await role.inputValue()).toBe("owner")
  expect(posts).toStrictEqual([{ email: guest }])
}, 30_000)
