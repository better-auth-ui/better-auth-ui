import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser } from "playwright"
import { createServer, type ViteDevServer } from "vite"
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest"

let server: ViteDevServer | undefined
let browser: Browser | undefined
let cacheDir: string
let origin: string

beforeAll(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), "organizations-settings-preview-"))
  server = await createServer({
    envDir: false,
    cacheDir,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === "string")
    throw new Error("Missing preview server address")
  origin = `http://127.0.0.1:${address.port}`
  const executablePath = process.env["CHROMIUM_PATH"]
  browser = await chromium.launch(executablePath ? { executablePath } : {})
})

afterAll(async () => {
  await browser?.close()
  await server?.close()
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
})

async function openStory(
  story:
    | "Organizations"
    | "OrganizationsSettings"
    | "OrganizationSettings"
    | "UserInvitations"
    | "OrganizationSwitcher"
) {
  if (!browser) throw new Error("Missing preview browser")
  const page = await browser.newPage({ serviceWorkers: "block" })
  page.setDefaultTimeout(5000)
  const unexpected: string[] = []
  onTestFinished(async () => {
    await page.close()
    expect(unexpected).toStrictEqual([])
  })
  const url = `${origin}/organizations-preview-test.html`
  await page.route("**/*", (route) => {
    const req = route.request()
    if (req.url() === url && req.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body><script type="module">import * as stories from '/src/organizations.stories.ts';document.body.append(stories.${story}.render())</script></body>`
      })
    if (
      req.method() === "GET" &&
      new URL(req.url()).origin === origin &&
      ["script", "stylesheet", "font", "image"].includes(req.resourceType())
    )
      return route.continue()
    unexpected.push(`${req.method()} ${req.url()}`)
    return route.abort()
  })
  await page.goto(url)
  return page
}

it.each(["Organizations", "OrganizationsSettings"] as const)(
  "shows the three memberships in reference order in %s",
  async (story) => {
    const page = await openStory(story)
    const links = page.getByRole("link", { name: /^Manage /u })
    await links.first().waitFor()
    await expect
      .poll(() =>
        links.evaluateAll((elements) =>
          elements.map((el) => [
            el.getAttribute("aria-label"),
            el.getAttribute("href")
          ])
        )
      )
      .toEqual([
        ["Manage Acme Inc.", "/organization/@acme/settings"],
        ["Manage Globex Corporation", "/organization/@globex/settings"],
        ["Manage Initech", "/organization/@initech/settings"]
      ])
    expect(
      await page.getByRole("heading", { name: "Invitations" }).count()
    ).toBe(story === "Organizations" ? 0 : 1)
    if (story === "Organizations") return
    const inbox = page.getByRole("region", { name: "Invitations" })
    await inbox.getByText("Initech", { exact: true }).waitFor()
    await inbox.getByText("Member", { exact: true }).waitFor()
    await inbox.getByRole("button", { name: "Reject invitation" }).click()
    await inbox.getByText("No invitations", { exact: true }).waitFor()
    expect(await links.count()).toBe(3)
  }
)

it("preserves the singular settings, default inbox and switcher fixtures", async () => {
  const singular = await openStory("OrganizationSettings")
  await singular
    .getByRole("heading", { name: "Organization profile" })
    .waitFor()
  await singular.getByRole("heading", { name: "Danger zone" }).waitFor()
  expect(await singular.getByRole("link", { name: /^Manage /u }).count()).toBe(
    0
  )
  const inbox = await openStory("UserInvitations")
  await inbox.getByText("Billing Guild", { exact: true }).waitFor()
  await inbox.getByText("Admin", { exact: true }).waitFor()
  const switcher = await openStory("OrganizationSwitcher")
  await switcher.getByRole("button", { name: /Acme Labs/u }).click()
  await switcher.getByText("Design Studio", { exact: true }).waitFor()
})
