import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it("shows provider availability and preserves the display username on routed signup and reload", async () => {
  const site = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true,
    renderAccountDocument: () =>
      readFile(new URL("../dist/index.html", import.meta.url), "utf8"),
    usernameOptions: {
      isUsernameAvailable: true,
      displayUsername: true,
      usernamePrefix: "@",
      localization: {
        usernameAvailable: "Available handle",
        usernameTaken: "Taken handle"
      }
    }
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      await page.goto(`${site.origin}/auth/sign-up`)
      const handle = page.locator('input[name="username"]')
      await handle.fill("fixture.account")
      await page.getByText("Taken handle", { exact: true }).waitFor()
      await handle.fill("fresh.handle")
      await page.getByText("Available handle", { exact: true }).waitFor()
      await page.locator('input[name="displayUsername"]').fill("FreshHandle")
      await page.locator('input[name="name"]').fill("Synthetic User")
      await page
        .locator('input[type="email"]')
        .fill("handle.browser@example.test")
      await page
        .locator('input[type="password"]')
        .fill("synthetic-browser-password")
      await page.locator('button[type="submit"]').click()
      await page.waitForURL(`${site.origin}/settings/account`)
      await page.reload()
      expect(await handle.inputValue()).toBe("fresh.handle")
      expect(
        await page.locator('input[name="displayUsername"]').inputValue()
      ).toBe("FreshHandle")
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 45_000)
