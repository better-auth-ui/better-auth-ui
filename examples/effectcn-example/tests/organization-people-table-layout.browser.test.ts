import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each([390, 1280])(
  "keeps table rows compact, identities accessible and pending actions aligned at %i px",
  async (width) => {
    const viteCacheDir = await mkdtemp(
      join(tmpdir(), "effectcn-people-table-layout-")
    )
    onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      enableOrganizationSettings: true,

      viteCacheDir
    })
    onTestFinished(() => site.close())
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    onTestFinished(() => browser.close())
    const page = await browser.newPage({
      baseURL: site.origin,
      extraHTTPHeaders: { Origin: site.origin }
    })
    page.setDefaultTimeout(5000)
    const settings = "/api/auth/organization-settings"
    const email = "table-layout@example.test"
    expect(
      (
        await page.request.post("/api/auth/sign-up/email", {
          data: {
            name: "Table sort viewer",
            username: "table.sort.viewer",
            email,
            password: fixture.password
          }
        })
      ).status()
    ).toBe(200)
    const created = await page.request.post(settings, {
      data: {
        action: "create",
        slug: "table-layout-org",
        name: "Table sort org"
      }
    })
    expect(created.status()).toBe(200)
    const { activeOrganizationId: id } = (await created.json()) as {
      activeOrganizationId: string
    }
    const people = `${settings}/people/${id}`
    const path = "/organization/@table-layout-org/people"
    const longName = "Long member identity ".repeat(7).trim()
    const longEmail = `long-${"identity".repeat(9)}@example.test`
    const members = [0, 1, 2].map((index) => ({
      id: `layout-${index}`,
      name: index === 0 ? longName : index === 1 ? "Ada" : "Jane Doe",
      email: index === 0 ? longEmail : `short-${index}@example.test`,
      role: "member"
    }))
    const invitations = ["pending", "accepted", "rejected", "canceled"].map(
      (status) => ({
        id: `layout-${status}`,
        email: `${status}@example.test`,
        role: "member",
        status,
        createdAt: "2026-01-01T12:00:00.000Z",
        canResend: status === "pending"
      })
    )
    await page.route(`**${people}`, (route) =>
      route.fulfill({
        json: { organizationId: id, members, invitations, canInvite: false }
      })
    )
    await page.goto(path)
    const memberRegion = page.getByRole("region", {
      name: "Members",
      exact: true
    })
    const memberTable = memberRegion.getByRole("table")
    const inviteRegion = page.getByRole("region", {
      name: "Invitations",
      exact: true
    })
    const pending = inviteRegion
      .getByRole("row")
      .filter({ hasText: "pending@example.test" })
    await page.setViewportSize({ width, height: 900 })
    const row = memberTable.getByRole("row").filter({ hasText: longEmail })
    await row.waitFor()
    const identity = row.getByRole("button", {
      name: `View member identity: ${longName}`,
      exact: true
    })
    expect(
      await row.evaluate((el) => el.getBoundingClientRect().height)
    ).toBeLessThanOrEqual(52)
    expect(
      await memberTable.evaluate((el) => el.getBoundingClientRect().height)
    ).toBeLessThanOrEqual(195)
    const emailText = row.getByText(longEmail, { exact: true })
    expect(
      await emailText.evaluate((el) => getComputedStyle(el).whiteSpace)
    ).toBe("nowrap")
    await identity.press("Enter")
    const details = page.getByRole("dialog", { name: "Member identity" })
    await details.getByText(longEmail, { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    await details.waitFor({ state: "hidden" })
    expect(await identity.evaluate((el) => el === document.activeElement)).toBe(
      true
    )
    expect(
      await row
        .getByText("Member", { exact: true })
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    ).toBe("rgba(0, 0, 0, 0)")
    const resend = pending.getByRole("button", { name: "Resend invitation" })
    const cancel = pending.getByRole("button", {
      name: "Cancel invitation",
      exact: true
    })
    const left = await resend.boundingBox(),
      right = await cancel.boundingBox()
    if (!left || !right) throw new Error("Missing invitation actions")
    expect(left.y).toBe(right.y)
    expect(right.x - left.x - left.width).toBe(8)
    expect([left.width, left.height, right.width, right.height]).toStrictEqual([
      32, 32, 32, 32
    ])
    for (const [name, initials] of [
      ["Jane Doe", "JA"],
      ["Ada", "AD"]
    ] as const) {
      const avatar = memberTable
        .getByRole("button", { name: `View member identity: ${name}` })
        .getByRole("img", { name })
      expect.soft(await avatar.allTextContents()).toEqual([initials])
    }
    for (const action of [resend, cancel]) {
      const svg = action.locator("svg")
      expect.soft(await svg.getAttribute("stroke-linecap")).toBe("round")
      expect.soft(await svg.getAttribute("fill")).toBe("none")
      expect.soft(await svg.locator("path").count()).toBe(2)
    }
    const pager = memberRegion.getByRole("navigation")
    const size = pager.getByRole("button", { name: "Rows per page: 10" })
    expect(await size.count()).toBe(1)
    await size.press("ArrowDown")
    const choices = page.getByRole("menuitemradio")
    expect(await choices.allTextContents()).toStrictEqual(["10", "20", "50"])
    const menu = page.getByRole("menu")
    const anchorBox = await size.boundingBox(),
      menuBox = await menu.boundingBox()
    if (!anchorBox || !menuBox) throw new Error("Missing page size menu")
    expect(
      Math.abs(menuBox.x + menuBox.width - anchorBox.x - anchorBox.width)
    ).toBeLessThanOrEqual(1)
    expect(await choices.first().getAttribute("aria-checked")).toBe("true")
    expect(await choices.first().locator("svg").count()).toBe(1)
    await page.keyboard.press("ArrowDown")
    expect(
      await choices
        .nth(1)
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    ).not.toBe("rgba(0, 0, 0, 0)")
    await page.keyboard.press("Enter")
    await pager.getByRole("button", { name: "Rows per page: 20" }).click()
    await choices.first().click()
    const range = await pager.getByRole("status").boundingBox()
    const pageOf = await pager
      .getByText("Page 1 of 1", { exact: true })
      .boundingBox()
    if (!range || !pageOf) throw new Error("Missing pagination information")
    const checkStackedPager = async () => {
      expect((await memberTable.boundingBox())?.width).toBe(358)
      const next = await pager
        .getByRole("button", { name: "Next page" })
        .boundingBox()
      const last = await pager
        .getByRole("button", { name: "Last page" })
        .boundingBox()
      if (!next || !last) throw new Error("Missing pager buttons")
      expect(next.y).toBe(anchorBox.y)
      expect(last.y).toBe(next.y + next.height + 8)
      expect(pageOf.y).toBeGreaterThanOrEqual(range.y + range.height)
    }
    const checkInlinePager = () => {
      expect(
        Math.abs(pageOf.y + pageOf.height / 2 - range.y - range.height / 2)
      ).toBeLessThanOrEqual(1)
    }
    if (width === 390) await checkStackedPager()
    else checkInlinePager()
    const footerHeight = await pager.evaluate(
      (el) => el.getBoundingClientRect().height
    )
    expect(footerHeight).toBe(width === 390 ? 100.5 : 28)
    expect(await pager.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true
    )
    expect(
      await memberTable.evaluate((el) => el.getBoundingClientRect().width)
    ).toBe(
      await memberRegion.evaluate((el) => el.getBoundingClientRect().width)
    )
    const colors = []
    for (const status of ["Pending", "Accepted", "Rejected", "Canceled"]) {
      colors.push(
        await inviteRegion
          .getByRole("cell", { name: status, exact: true })
          .getByText(status, { exact: true })
          .evaluate((el) => getComputedStyle(el).color)
      )
    }
    expect(new Set(colors).size).toBe(4)

    // Mount the same server-rendered route with a consumer's plugin settings.
    await page.route("**/src/main.ts*", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `
    import { Layer } from "/@id/effect";
    import { AuthSettings } from "/@id/@better-auth-ui/effect-ui";
    import { createAuthClient } from "/@id/better-auth/client";
    import { organizationPlugin, organizationCommandsLive } from "/src/components/auth/organization/organization-plugin.ts";
    import { mountOrganizationContext } from "/src/mount-organizations.ts";
    const settings = AuthSettings.layer({
      authClient: createAuthClient(),
      plugins: [organizationPlugin({
        slug: "table-layout-org",
        localization: { pageOf: "Página {{page}} de {{pages}}" }
      })]
    });
    mountOrganizationContext({
      root: document.querySelector("#app"),
      headerAccount: null,
      page: "people",
      layer: organizationCommandsLive.pipe(Layer.provideMerge(settings))
    });
  `
      })
    )
    await page.reload()
    for (const region of [memberRegion, inviteRegion]) {
      await region
        .getByRole("navigation")
        .getByText("Página 1 de 1", { exact: true })
        .waitFor()
    }
  },
  60_000
)
