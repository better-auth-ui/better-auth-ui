import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("pages scoped invitation rows locally and keeps selected rows when changing page and columns", async () => {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-local-table-"))
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      enableOrganizationSettings: true,
      viteCacheDir
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({
          baseURL: site.origin,
          extraHTTPHeaders: { Origin: site.origin }
        })
        expect(
          (
            await page.request.post("/api/auth/sign-up/email", {
              data: {
                name: "Table Owner",
                username: "table.owner",
                email: "table-owner@example.test",
                password: fixture.password
              }
            })
          ).status()
        ).toBe(200)
        const endpoint = "/api/auth/organization-settings"
        expect(
          (
            await page.request.post(endpoint, {
              data: {
                action: "create",
                name: "Table People",
                slug: "table-people"
              }
            })
          ).status()
        ).toBe(200)
        const { organizations } = (await (
          await page.request.get(endpoint)
        ).json()) as { organizations: { id: string; slug: string }[] }
        const organization = organizations.find(
          ({ slug }) => slug === "table-people"
        )
        if (!organization) throw new Error("Expected the opened organization")
        const people = `${endpoint}/people/${organization.id}`
        for (let i = 0; i < 11; i++)
          expect(
            (
              await page.request.post(people, {
                data: {
                  email: `guest-${String(i).padStart(2, "0")}@example.test`
                }
              })
            ).status()
          ).toBe(200)
        const snapshot = (await (await page.request.get(people)).json()) as {
          invitations: { email: string; createdAt: string }[]
        }
        const first = snapshot.invitations[0]
        if (!first) throw new Error("Expected persisted invitation")
        const reads: string[] = []
        page.on("request", (request) => {
          if (
            new URL(request.url()).pathname === people &&
            request.method() === "GET"
          )
            reads.push(request.url())
        })
        await page.goto("/organization/@table-people/people")
        const region = page.getByRole("region", { name: "Invitations" })
        const table = region.getByRole("table")
        const firstRow = table.getByRole("row").filter({ hasText: first.email })
        await firstRow.waitFor()
        expect(await firstRow.locator("time").getAttribute("datetime")).toBe(
          first.createdAt
        )
        expect(await firstRow.locator("time").textContent()).toBe(
          await page.evaluate(
            (iso) =>
              new Intl.DateTimeFormat(undefined, {
                dateStyle: "short",
                timeStyle: "short"
              }).format(new Date(iso)),
            first.createdAt
          )
        )
        const initialReads = reads.length
        expect(initialReads).toBeGreaterThan(0)
        expect(
          await region
            .getByRole("button", { name: /^Rows per page:/u })
            .textContent()
        ).toBe("Rows per page: 10")
        const selectAll = region.getByRole("checkbox", {
          name: "Select all rows on this page"
        })
        await selectAll.press("Space")
        await region.getByText("10 selected", { exact: true }).waitFor()
        await region.getByRole("button", { name: "Last page" }).press("Enter")
        await region.getByText("11–11 of 11", { exact: true }).waitFor()
        expect(await selectAll.getAttribute("aria-checked")).toBe("false")
        await region.getByRole("button", { name: "Columns" }).press("ArrowDown")
        await region.getByRole("menuitemcheckbox", { name: "Status" }).click()
        expect(
          await table.getByRole("columnheader", { name: "Status" }).count()
        ).toBe(0)
        await region.getByRole("button", { name: "First page" }).press("Enter")
        await firstRow.waitFor()
        expect(await selectAll.getAttribute("aria-checked")).toBe("true")
        expect(reads).toHaveLength(initialReads)
        const memberRegion = page.getByRole("region", { name: "Members" })
        await memberRegion.getByRole("button", { name: "Columns" }).click()
        await memberRegion
          .getByRole("menuitemcheckbox", { name: "Role" })
          .click()
        await page.reload()
        await firstRow.waitFor()
        expect(
          await table.getByRole("columnheader", { name: "Status" }).count()
        ).toBe(0)
        expect(
          await table.getByRole("columnheader", { name: "Role" }).count()
        ).toBe(1)
        expect(
          await memberRegion.getByRole("columnheader", { name: "Role" }).count()
        ).toBe(0)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}, 60_000)
