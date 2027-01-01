import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

it("shows the signed-in user on Account and opens the existing actions without changing the session", async () => {
  const example = await startExample({ port: 0, database: "fixture" })
  const account = `${example.origin}/settings/account`
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const protectedResponse = await page.request.get(account, {
        maxRedirects: 0
      })
      expect(protectedResponse.status()).toBe(303)
      expect(await protectedResponse.text()).toBe("")
      await page.goto(`${example.origin}/auth/sign-in`)
      await page.getByLabel("Username", { exact: true }).fill(fixture.email)
      await page.getByLabel("Password", { exact: true }).fill(fixture.password)
      await page.getByRole("button", { name: "Sign In", exact: true }).click()
      await page.waitForURL(account)
      await page
        .getByRole("heading", { name: "Account", exact: true })
        .waitFor()
      const trigger = page.getByRole("button", { name: "Account", exact: true })
      await trigger.waitFor({ timeout: 2000 })
      const profile = page.locator("#account-user")
      const email = profile.getByText(fixture.email, { exact: true })
      await email.waitFor()
      expect(
        await profile.getByText(fixture.name, { exact: true }).isVisible()
      ).toBe(true)
      const writes: string[] = []
      page.on("request", (request) => {
        if (request.method() === "POST") writes.push(request.method())
      })
      await trigger.press("ArrowDown")
      const settings = page.getByRole("menuitem", {
        name: "Settings",
        exact: true
      })
      const signOut = page.getByRole("menuitem", {
        name: "Sign Out",
        exact: true
      })
      await settings.waitFor()
      expect(await settings.getAttribute("href")).toBe("/settings/account")
      expect(await signOut.getAttribute("href")).toBe("/auth/sign-out")
      await settings.press("Escape")
      expect(await trigger.getAttribute("aria-expanded")).toBe("false")
      expect(
        await trigger.evaluate((element) => element === document.activeElement)
      ).toBe(true)
      expect(writes).toStrictEqual([])
      const reloaded = await page.reload()
      expect(reloaded?.status()).toBe(200)
      expect(reloaded?.headers()["cache-control"]).toBe("no-store")
      await trigger.waitFor()
      await email.waitFor()
      expect(
        await profile.getByText(fixture.name, { exact: true }).isVisible()
      ).toBe(true)

      const home = await page.goto(example.origin)
      expect(home?.status()).toBe(200)
      expect(home?.headers()["cache-control"]).toBe("no-store")
      expect(home?.headers()["set-cookie"]).toBeUndefined()
      const homeMenu = page
        .getByRole("main")
        .getByRole("button", { name: "Account", exact: true })
      await homeMenu.click()
      await page
        .getByRole("menuitem", { name: "Settings", exact: true })
        .waitFor()
      expect(
        await page
          .getByRole("menuitem", { name: "Sign Out", exact: true })
          .count()
      ).toBe(1)
      expect(
        await page
          .getByRole("menuitem", { name: "Sign In", exact: true })
          .count()
      ).toBe(0)
      expect(writes).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
}, 20_000)
