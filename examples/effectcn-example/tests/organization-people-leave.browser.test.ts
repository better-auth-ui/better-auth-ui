import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each([false, true])(
  "confirms a scoped leave once and restores focus on cancel (paged: %s)",
  async (paged) => {
    const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-people-leave-"))
    onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      enableOrganizationSettings: true,
      ...(paged && { organizationMemberPageSize: 5 }),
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
    const email = "leave@example.test"
    expect(
      (
        await page.request.post("/api/auth/sign-up/email", {
          data: {
            name: "Leave",
            username: "leave.viewer",
            email,
            password: fixture.password
          }
        })
      ).status()
    ).toBe(200)
    const created = await page.request.post(settings, {
      data: { action: "create", slug: "leave-org", name: "Leave org" }
    })
    expect(created.status()).toBe(200)
    const { activeOrganizationId: id } = (await created.json()) as {
      activeOrganizationId: string
    }
    const people = `${settings}/people/${id}`
    const path = "/organization/@leave-org/people"
    const trigger = page
      .getByRole("row")
      .filter({ hasText: email })
      .getByRole("button", { name: "Leave organization", exact: true })
    await page.goto(path)
    await page.getByRole("row").filter({ hasText: email }).waitFor()
    expect(await trigger.count()).toBe(0)
    await page.route(`**${people}*`, async (route) => {
      const response = await route.fetch()
      const snapshot = (await response.json()) as {
        viewerMembership: { id: string }
      }
      await route.fulfill({
        response,
        json: {
          ...snapshot,
          viewerMembership: { id: snapshot.viewerMembership.id, canLeave: true }
        }
      })
    })
    let writes = 0
    await page.route(`**${settings}/lifecycle/${id}/leave`, async (route) => {
      expect(route.request().method()).toBe("POST")
      expect(route.request().postDataJSON()).toStrictEqual({})
      writes++
      await route.fulfill({
        json: {
          organizationId: writes === 1 ? "foreign" : id,
          action: "leave"
        }
      })
    })
    await page.reload()
    await trigger.click()
    const dialog = page.getByRole("alertdialog", { name: "Leave organization" })
    await dialog.getByRole("button", { name: "Cancel" }).press("Escape")
    await dialog.waitFor({ state: "detached" })
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(
      true
    )
    expect(writes).toBe(0)
    await trigger.press("Enter")
    const submit = dialog.getByRole("button", { name: "Leave organization" })
    await submit.click()
    await dialog.getByRole("alert").waitFor()
    expect(new URL(page.url()).pathname).toBe(path)
    expect(writes).toBe(1)
    await dialog.locator("form").evaluate((form) => {
      if (!(form instanceof HTMLFormElement))
        throw new TypeError("Expected a leave confirmation form")
      form.requestSubmit()
      form.requestSubmit()
    })
    await page.waitForURL("**/settings/organizations")
    expect(writes).toBe(2)
  },
  60_000
)
