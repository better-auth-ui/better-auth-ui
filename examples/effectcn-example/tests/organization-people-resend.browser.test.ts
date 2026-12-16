import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("renews only an eligible pending invitation and never claims unconfirmed delivery", async () => {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-people-table-resend-")
  )
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationMemberPageSize: 5,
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
  const email = "table-resend@example.test"
  expect(
    (
      await page.request.post("/api/auth/sign-up/email", {
        data: {
          name: "Table resend viewer",
          username: "table.resend.viewer",
          email,
          password: fixture.password
        }
      })
    ).status()
  ).toBe(200)
  const created = await page.request.post(settings, {
    data: {
      action: "create",
      slug: "table-resend-org",
      name: "Table resend org"
    }
  })
  expect(created.status()).toBe(200)
  const { activeOrganizationId: id } = (await created.json()) as {
    activeOrganizationId: string
  }
  const people = `${settings}/people/${id}`
  const path = "/organization/@table-resend-org/people"
  const guest = "renewal@example.test"
  const createdInvite = await page.request.post(people, {
    data: { email: guest }
  })
  expect(createdInvite.status()).toBe(200)
  const { invitation } = (await createdInvite.json()) as {
    invitation: { id: string }
  }
  const canceledGuest = "canceled@example.test"
  const other = await page.request.post(people, {
    data: { email: canceledGuest }
  })
  expect(other.status()).toBe(200)
  const canceled = (await other.json()) as { invitation: { id: string } }
  expect(
    (
      await page.request.post(`${people}/cancel-invitation`, {
        data: { invitationId: canceled.invitation.id }
      })
    ).status()
  ).toBe(200)
  let reads = 0
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname === people &&
      request.method() === "GET"
    )
      reads++
  })
  let writes = 0
  const waiting = Promise.withResolvers<boolean>()
  await page.route(`**${people}/resend-invitation`, async (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().postDataJSON()).toStrictEqual({
      invitationId: invitation.id
    })
    writes++
    if (writes === 1) return route.fulfill({ status: 403, json: {} })
    if (writes === 2) {
      const response = await route.fetch()
      return route.fulfill({
        response,
        json: { ...(await response.json()), organizationId: "wrong" }
      })
    }
    await waiting.promise
    return route.continue()
  })
  await page.goto(path)
  const members = page.getByRole("region", { name: "Members" })
  const row = page.getByRole("row").filter({ hasText: guest })
  const resend = row.getByRole("button", { name: "Resend invitation" })
  await resend.waitFor()
  const canceledRow = page.getByRole("row").filter({ hasText: canceledGuest })
  await canceledRow.waitFor()
  expect(
    await canceledRow.getByRole("button", { name: "Resend invitation" }).count()
  ).toBe(0)
  const originalReads = reads
  const memberRange = await members
    .getByRole("navigation")
    .getByRole("status")
    .textContent()
  for (let i = 0; i < 2; i++) {
    await resend.click()
    await row.getByRole("alert").waitFor()
    expect(
      await row
        .getByRole("status")
        .filter({ hasText: /Invitation renewed/u })
        .count()
    ).toBe(0)
  }
  await resend.evaluate((el) => {
    if (!(el instanceof HTMLButtonElement))
      throw new TypeError("Expected resend button")
    el.click()
    el.click()
  })
  await expect.poll(() => writes).toBe(3)
  expect(await resend.isDisabled()).toBe(true)
  waiting.resolve(true)
  await row
    .getByText("Invitation renewed. Email delivery is not confirmed.", {
      exact: true
    })
    .waitFor()
  expect(
    await members.getByRole("navigation").getByRole("status").textContent()
  ).toBe(memberRange)
  expect(reads).toBe(originalReads)
}, 60_000)
