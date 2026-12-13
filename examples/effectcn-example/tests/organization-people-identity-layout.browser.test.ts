import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, it, onTestFinished } from "vitest"

it("allocates the available column space to member identity and preserves sole-owner capabilities", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-identity-layout-"))
  onTestFinished(() => rm(cacheDir, { recursive: true, force: true }))
  const server = await createServer({
    cacheDir,
    envDir: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }
  })
  onTestFinished(() => server.close())
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === "string")
    throw new Error("Expected local preview server")
  const origin = `http://127.0.0.1:${address.port}`
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.route(`${origin}/host`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div style="width:min(calc(100vw - 32px),836px);box-sizing:border-box;border:1px solid"><iframe title="People" data-organization-layout="host" src="/preview" style="border:0;width:100%;height:1000px"></iframe></div>'
    })
  )
  await page.route(`${origin}/preview`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html data-mode="light"><meta name="viewport" content="width=device-width, initial-scale=1"><body><script type="module">import {OrganizationPeople} from "/src/organizations.stories.ts"; document.body.append(OrganizationPeople.render())</script></body></html>'
    })
  )
  await page.goto(`${origin}/host`)
  const view = page.frameLocator("iframe")
  const members = view.getByRole("table", { name: "Members" })
  const self = members
    .getByRole("row")
    .filter({ hasText: "owner@example.test" })
  await self.getByRole("button", { name: "Change role" }).waitFor()
  expect(
    await self.getByRole("button", { name: "Leave organization" }).count()
  ).toBe(0)
  const identity = members.getByRole("button", {
    name: "View member identity: Jane Doe"
  })
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    const name = identity.getByText("Jane Doe", { exact: true })
    const email = identity.getByText("jane.doe@example.test", { exact: true })
    await name.waitFor()
    const usableIdentityWidth = await name.evaluate((el) => el.clientWidth)
    const pagerHeight = await view
      .getByRole("navigation", { name: "Member pages" })
      .evaluate((el) => el.clientHeight)
    console.info({ viewport: width, usableIdentityWidth, pagerHeight })
    const checkMobilePager = async () => {
      expect((await members.boundingBox())?.width).toBe(324)
      expect(pagerHeight).toBe(101)
      const pager = view.getByRole("navigation", { name: "Member pages" })
      const previous = await pager
        .getByRole("button", { name: "Previous page" })
        .boundingBox()
      const next = await pager
        .getByRole("button", { name: "Next page" })
        .boundingBox()
      const last = await pager
        .getByRole("button", { name: "Last page" })
        .boundingBox()
      if (!previous || !next || !last) throw new Error("Missing pager buttons")
      expect(next.y).toBe(previous.y + previous.height + 8)
      expect(last.y).toBe(next.y)
      expect(last.x).toBe(next.x + next.width + 8)
      expect(
        await pager.evaluate((el) => el.scrollWidth <= el.clientWidth)
      ).toBe(true)
    }
    if (width === 390) await checkMobilePager()
    expect(usableIdentityWidth).toBeGreaterThanOrEqual(73)
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true
    )
    await identity.press("Enter")
    await view
      .getByRole("dialog", { name: "Member identity" })
      .getByText("jane.doe@example.test", { exact: true })
      .waitFor()
    await page.keyboard.press("Escape")
    expect(await email.textContent()).toBe("jane.doe@example.test")
    const cancel = view.getByRole("button", { name: "Cancel invitation" })
    expect(
      await cancel.locator("svg").evaluate((el) => getComputedStyle(el).color)
    ).toBe(
      await cancel.evaluate((el) => {
        const probe = document.createElement("span")
        probe.style.color = "var(--destructive)"
        el.append(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      })
    )
    const pager = view.getByRole("navigation", { name: "Member pages" })
    expect(
      await pager
        .getByRole("button", { name: "Rows per page: 10", exact: true })
        .count()
    ).toBe(1)
    expect(
      await pager
        .getByRole("button", { name: /^Rows per page:/u })
        .textContent()
    ).toBe("Rows per page: 10")
  }
}, 60_000)
