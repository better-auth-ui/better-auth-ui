import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("keeps local member selections across pages and applies Shift sorting in source order", async () => {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-people-table-sort-")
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
  const email = "table-sort@example.test"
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
    data: { action: "create", slug: "table-sort-org", name: "Table sort org" }
  })
  expect(created.status()).toBe(200)
  const { activeOrganizationId: id } = (await created.json()) as {
    activeOrganizationId: string
  }
  const people = `${settings}/people/${id}`
  const path = "/organization/@table-sort-org/people"
  const rows = Array.from({ length: 11 }, (_, i) => ({
    id: `test-member-${i}`,
    name: `Person ${String(10 - i).padStart(2, "0")}`,
    email: `member-${i}@example.test`,
    role: i % 2 === 0 ? "member" : "admin"
  }))
  let reads = 0
  await page.route(`**${people}`, async (route) => {
    expect(route.request().method()).toBe("GET")
    reads++
    await route.fulfill({
      json: {
        organizationId: id,
        members: rows,
        invitations: [],
        canInvite: false
      }
    })
  })
  await page.route(`**${people}/remove-member/*`, async (route) => {
    expect(route.request().method()).toBe("GET")
    const memberId = new URL(route.request().url()).pathname.split("/").at(-1)
    await route.fulfill({
      json: {
        organizationId: id,
        memberId,
        canRemove: rows.some((row) => row.id === memberId)
      }
    })
  })
  await page.goto(path)
  const members = page.getByRole("region", { name: "Members" })
  const table = members.getByRole("table")
  const firstRow = table
    .getByRole("row")
    .filter({ hasText: "member-0@example.test" })
  const checkbox = firstRow.getByRole("checkbox")
  await checkbox.click()
  await members.getByText("1 selected", { exact: true }).waitFor()
  await members.getByRole("button", { name: "Last page" }).press("Enter")
  await members.getByText("11–11 of 11").waitFor()
  await table
    .getByRole("row")
    .filter({ hasText: "member-10@example.test" })
    .getByRole("checkbox")
    .click()
  await members.getByText("2 selected", { exact: true }).waitFor()
  await members.getByRole("button", { name: "First page" }).press("Enter")
  expect(await checkbox.getAttribute("aria-checked")).toBe("true")
  const names = () =>
    table
      .locator("tbody tr")
      .evaluateAll((trs) =>
        trs.map((tr) => /Person \d+/u.exec(tr.textContent)?.[0])
      )
  expect(await names()).toStrictEqual(rows.slice(0, 10).map((row) => row.name))
  const role = table.getByRole("columnheader", { name: "Role" })
  const person = table.getByRole("columnheader", { name: "Member" })
  await role.getByRole("button").click()
  await person.getByRole("button").click({ modifiers: ["Shift"] })
  expect(await role.innerText()).toContain("1")
  expect(await person.innerText()).toContain("2")
  expect(await person.getAttribute("aria-sort")).toBe("ascending")
  expect(await names()).toStrictEqual(
    [...rows]
      .sort(
        (a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)
      )
      .slice(0, 10)
      .map((row) => row.name)
  )
  await person.getByRole("button").click({ modifiers: ["Shift"] })
  expect(await person.getAttribute("aria-sort")).toBe("descending")
  await person.getByRole("button").click({ modifiers: ["Shift"] })
  expect(await person.getAttribute("aria-sort")).toBe("none")
  await role.getByRole("button").click()
  await role.getByRole("button").click()
  expect(await names()).toStrictEqual(rows.slice(0, 10).map((row) => row.name))
  expect(reads).toBe(1)
}, 60_000)
