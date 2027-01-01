import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("persists profile and verified email, then switches and removes only the selected account", async () => {
  const delivered = Promise.withResolvers<string>()
  const site = await startExampleSite({
    port: await availablePort(),
    dev: false,
    inspect: false,
    database: "fixture",
    captureAccountEmailChangeOtp: ({ code }) => {
      delivered.resolve(code)
    }
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const headers = { Origin: site.origin }
      expect(
        (
          await page.request.post(`${site.origin}/api/auth/sign-in/username`, {
            headers,
            data: { username: "fixture.account", password: fixture.password }
          })
        ).status()
      ).toBe(200)
      await page.goto(`${site.origin}/settings/account`)
      const name = page.getByRole("textbox", { name: "Name", exact: true })
      await name.fill("Edited Fixture")
      const saved = page.waitForResponse((r) =>
        r.url().endsWith("/account-settings/profile")
      )
      await page.getByRole("button", { name: /save changes/iu }).click()
      expect((await saved).status()).toBe(200)
      await page
        .getByRole("button", { name: "Sign Out of Edited Fixture" })
        .waitFor()
      const newEmail = "edited@example.test"
      const form = page.getByRole("form", { name: /change email/iu })
      await form.locator('input[name="email"]').fill(newEmail)
      await form.locator('button[type="submit"]').click()
      await form.locator('input[name="otp"]').fill(await delivered.promise)
      const confirmed = page.waitForResponse((r) =>
        r.url().endsWith("/account-settings/email/confirm")
      )
      await form.locator('button[type="submit"]').click()
      expect((await confirmed).status()).toBe(200)
      await expect
        .poll(() => form.locator('input[name="email"]').inputValue())
        .toBe(newEmail)

      const second = {
        name: "Second Account",
        username: "second.account",
        email: "second-account@example.test",
        password: "synthetic-second-password"
      }
      expect(
        (
          await page.request.post(`${site.origin}/api/auth/sign-up/email`, {
            headers,
            data: second
          })
        ).status()
      ).toBe(200)
      await page.reload()
      await page
        .getByRole("button", { name: "Options for Edited Fixture" })
        .click()
      await page.getByRole("menuitem", { name: /switch account/iu }).click()
      await expect.poll(() => name.inputValue()).toBe("Edited Fixture")
      await page
        .getByRole("button", { name: "Options for Second Account" })
        .click()
      await page.getByRole("menuitem", { name: /sign out/iu }).click()
      await expect
        .poll(() =>
          page
            .getByRole("button", { name: "Options for Second Account" })
            .count()
        )
        .toBe(0)
      await page.reload()
      await expect.poll(() => name.inputValue()).toBe("Edited Fixture")
      expect(await form.locator('input[name="email"]').inputValue()).toBe(
        newEmail
      )
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 30_000)
