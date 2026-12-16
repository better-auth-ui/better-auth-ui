import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { availablePort } from "./fixtures/account-settings-port"
import { startExampleSite } from "../server/run"

it.each([false, true])(
  "serves editable account settings only to its current user (dev=%s)",
  async (dev) => {
    const site = await startExampleSite({
      port: await availablePort(),
      dev,
      inspect: false,
      database: "fixture"
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const url = `${site.origin}/settings/account`
        const guest = await page.request.get(url, { maxRedirects: 0 })
        expect(guest.status()).toBe(303)
        expect(guest.headers()["location"]).toBe("/auth/sign-in")
        expect(guest.headers()["cache-control"]).toBe("no-store")
        expect(await guest.text()).toBe("")

        const login = await page.request.post(
          `${site.origin}/api/auth/sign-in/username`,
          {
            headers: { Origin: site.origin },
            data: { username: "fixture.account", password: fixture.password }
          }
        )
        expect(login.status()).toBe(200)
        await page.goto(site.origin)
        await page
          .getByRole("banner")
          .getByRole("button", { name: "Account", exact: true })
          .click()
        const [response] = await Promise.all([
          page.waitForResponse(
            (reply) =>
              reply.url() === url && reply.request().isNavigationRequest()
          ),
          page.getByRole("menuitem", { name: "Settings" }).click()
        ])
        expect(response.status()).toBe(200)
        expect(response.headers()["cache-control"]).toBe("no-store")
        const currentSection = page
          .getByRole("navigation", { name: "Settings" })
          .getByRole("link", { name: "Account", exact: true })
        await currentSection.waitFor()
        expect(await currentSection.count()).toBe(1)
        expect(await currentSection.getAttribute("aria-current")).toBe("page")
        const tabStyle = await currentSection.evaluate((link) => {
          const style = getComputedStyle(link)
          const list = link.parentElement
          if (!list) throw new Error("Missing account navigation list")
          return {
            height: style.height,
            border: style.borderWidth,
            padding: style.padding,
            listPadding: getComputedStyle(list).padding
          }
        })
        expect(tabStyle).toStrictEqual({
          height: "25px",
          border: "1px",
          padding: "2px 6px",
          listPadding: "3px"
        })
        const name = page.getByRole("textbox", { name: "Name", exact: true })
        await name.waitFor({ timeout: 5000 })
        expect(await name.inputValue()).toBe(fixture.name)
        expect(await name.isEditable()).toBe(true)
        await page.getByText("Appearance", { exact: true }).first().waitFor()

        const dark = page.getByRole("radio", { name: "Dark", exact: true })
        await dark.check()
        await expect
          .poll(() =>
            page.evaluate(() => document.documentElement.dataset["mode"])
          )
          .toBe("dark")
        await page.reload()
        await expect.poll(() => dark.isChecked()).toBe(true)
        const headerAccount = page
          .getByRole("banner")
          .getByRole("button", { name: "Account", exact: true })
        await headerAccount.click()
        expect(
          await page
            .getByRole("tab", { name: "Dark", exact: true })
            .getAttribute("aria-selected")
        ).toBe("true")
        await page.keyboard.press("Escape")

        const other = await browser.newPage()
        const second = {
          name: "Second Example",
          username: "second.example",
          email: "second@example.test",
          password: "synthetic-second-password"
        }
        const signUp = await other.request.post(
          `${site.origin}/api/auth/sign-up/email`,
          { headers: { Origin: site.origin }, data: second }
        )
        expect(signUp.status()).toBe(200)
        const secondResponse = await other.goto(url)
        expect(secondResponse?.headers()["cache-control"]).toBe("no-store")
        expect(await secondResponse?.text()).not.toContain(
          encodeURIComponent(fixture.email)
        )
        const otherName = other.getByRole("textbox", {
          name: "Name",
          exact: true
        })
        await expect.poll(() => otherName.inputValue()).toBe(second.name)
        await page.reload()
        await expect.poll(() => name.inputValue()).toBe(fixture.name)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  },
  30_000
)
