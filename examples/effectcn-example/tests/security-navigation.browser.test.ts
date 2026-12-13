import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each([false, true])(
  "protects Security and navigates from Account and back (dev=%s)",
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
        const security = `${site.origin}/settings/security`
        const guest = await page.request.get(security, { maxRedirects: 0 })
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
        await page.goto(`${site.origin}/settings/account`)
        const navigation = page.getByRole("navigation", { name: "Settings" })
        const [response] = await Promise.all([
          page.waitForResponse(
            (r) => r.url() === security && r.request().isNavigationRequest()
          ),
          navigation
            .getByRole("link", { name: "Security", exact: true })
            .click()
        ])
        expect(response.status()).toBe(200)
        expect(response.headers()["cache-control"]).toBe("no-store")
        expect(
          await navigation
            .getByRole("link", { name: "Security", exact: true })
            .getAttribute("aria-current")
        ).toBe("page")
        await page
          .getByRole("heading", { name: "Active sessions", exact: true })
          .waitFor()
        const save = page.getByRole("button", {
          name: "Update password",
          exact: true
        })
        expect(
          await save.evaluate((button) => getComputedStyle(button).borderRadius)
        ).toBe("8px")
        await navigation
          .getByRole("link", { name: "Account", exact: true })
          .click()
        await page.getByRole("textbox", { name: "Name", exact: true }).waitFor()
        expect(
          await navigation
            .getByRole("link", { name: "Account", exact: true })
            .getAttribute("aria-current")
        ).toBe("page")
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  }
)

it("uses Nova session actions and restores focus to an available control", async () => {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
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
      const login = await page.request.post(
        `${site.origin}/api/auth/sign-in/username`,
        {
          headers: { Origin: site.origin },
          data: { username: "fixture.account", password: fixture.password }
        }
      )
      expect(login.status()).toBe(200)

      const session = {
        userAgent: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-02-01T00:00:00.000Z"
      }
      const current = { ...session, sessionId: "current", current: true }
      const other = { ...session, sessionId: "other", current: false }
      let confirmed = 0
      const sessionsPath = `${site.origin}/api/auth/security-settings/sessions`
      await page.route(sessionsPath, (route) =>
        route.fulfill({
          json: { sessions: confirmed === 0 ? [current, other] : [current] }
        })
      )
      await page.route(`${sessionsPath}/revoke-others`, (route) => {
        expect(route.request().method()).toBe("POST")
        expect(route.request().postDataJSON()).toStrictEqual({})
        confirmed += 1
        return route.fulfill({ json: { confirmed: true } })
      })
      await page.goto(`${site.origin}/settings/security`)

      const button = (name: string) =>
        page.getByRole("button", { name, exact: true })
      const others = button("Sign out other devices")
      const everywhere = button("Sign out everywhere")
      const revoke = button("Revoke session")
      await revoke.waitFor()
      for (const action of [revoke, others, everywhere]) {
        expect
          .soft(
            await action.evaluate(
              (element) => getComputedStyle(element).borderRadius
            )
          )
          .toBe("8px")
      }

      const expectTint = async (alpha: number) => {
        const colors = await everywhere.evaluate(async (element, opacity) => {
          const sample = document.createElement("span")
          sample.style.color = "var(--destructive)"
          sample.style.backgroundColor = `color-mix(in oklab, var(--destructive) ${opacity}%, transparent)`
          element.append(sample)
          const actual = getComputedStyle(element)
          actual.getPropertyValue("background-color")
          await Promise.all(
            element.getAnimations().map((animation) => animation.finished)
          )
          const expected = getComputedStyle(sample)
          const actualColors = [actual.color, actual.backgroundColor]
          const expectedColors = [expected.color, expected.backgroundColor]
          sample.remove()
          return { actualColors, expectedColors }
        }, alpha)
        expect
          .soft(colors.actualColors, `destructive tint at ${alpha}%`)
          .toEqual(colors.expectedColors)
      }
      await expectTint(10)
      await everywhere.hover()
      await expectTint(20)
      await page.evaluate(() => {
        document.documentElement.classList.add("dark")
        document.documentElement.dataset["mode"] = "dark"
      })
      await expectTint(30)
      await page.mouse.move(0, 0)
      await expectTint(20)

      const focused = (action: ReturnType<typeof button>) =>
        action.evaluate(
          (element) => element.ownerDocument.activeElement === element
        )
      const dialog = page.getByRole("alertdialog", {
        name: "Sign out other devices"
      })
      await others.click()
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
      await dialog.waitFor({ state: "hidden" })
      await expect.poll(() => focused(others)).toBe(true)
      expect(confirmed).toBe(0)

      await others.click()
      await dialog
        .getByRole("button", { name: "Confirm sign out other devices" })
        .click()
      await revoke.waitFor({ state: "detached" })
      await everywhere.waitFor()
      expect(await others.isDisabled()).toBe(true)
      expect(await everywhere.isEnabled()).toBe(true)
      await expect.poll(() => focused(everywhere)).toBe(true)
      expect(confirmed).toBe(1)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 30_000)

it("preserves the HTML fallback for the trailing-slash Account URL in development", async () => {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture"
  })
  try {
    const response = await fetch(`${site.origin}/settings/account/`, {
      headers: { Accept: "text/html" },
      redirect: "manual"
    })
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toContain("text/html")
    expect(await response.text()).not.toContain('data-account-settings="true"')
  } finally {
    await site.close()
  }
})
