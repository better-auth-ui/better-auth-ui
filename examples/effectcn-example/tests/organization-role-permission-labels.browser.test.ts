import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("renders configured labels on the Roles route without inventing grants", async () => {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-permission-labels-")
  )
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      database: "fixture",
      dev: true,
      inspect: false,
      enableOrganizationSettings: true,
      enableOrganizationDynamicRoles: true,
      organizationOptions: {
        dynamicAccessControl: {
          permissions: {
            invitation: {
              label: "Invitations",
              actions: { create: "Send invite", imaginary: "Imaginary" }
            }
          }
        }
      },
      viteCacheDir
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch({
        ...(executablePath && { executablePath }),
        args: ["--disable-background-networking"]
      })
      try {
        const page = await browser.newPage({ baseURL: site.origin })
        page.setDefaultTimeout(5000)
        await page
          .context()
          .route("**/*", (route) =>
            new URL(route.request().url()).origin === site.origin
              ? route.fallback()
              : route.abort()
          )
        const headers = { Origin: site.origin }
        expect(
          (
            await page.request.post("/api/auth/sign-up/email", {
              headers,
              data: {
                username: "author",
                email: "author@example.test",
                name: "Author",
                password: fixture.password
              }
            })
          ).status()
        ).toBe(200)
        expect(
          (
            await page.request.post("/api/auth/organization-settings", {
              headers,
              data: { action: "create", slug: "north", name: "North" }
            })
          ).status()
        ).toBe(200)
        expect((await page.goto("/organization/@north/roles"))?.status()).toBe(
          200
        )
        await page
          .getByRole("button", { name: "Create role", exact: true })
          .click()
        const dialog = page.getByRole("dialog")
        const invite = dialog.getByRole("checkbox", {
          name: "Invitations: Send invite",
          exact: true
        })
        await invite.check()
        expect(
          await dialog.getByText("Imaginary", { exact: true }).count()
        ).toBe(0)
        await dialog.getByRole("textbox", { name: "Name" }).fill("auditor")
        await dialog.getByRole("button", { name: "Create role" }).click()
        await page
          .getByRole("button", { name: "View permissions for auditor" })
          .click()
        expect(await invite.isChecked()).toBe(true)
        const cancel = dialog.getByRole("checkbox", {
          name: "Invitations: cancel",
          exact: true
        })
        await cancel.check()
        await dialog.getByRole("button", { name: "Save changes" }).click()
        await page
          .getByText("Role permissions saved.", { exact: true })
          .waitFor()
        await page
          .getByRole("button", { name: "View permissions for auditor" })
          .click()
        expect(await invite.isChecked()).toBe(true)
        expect(await cancel.isChecked()).toBe(true)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}, 45_000)
