import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it("keeps the guest at home and exposes the same account actions in the header and page", async () => {
  const app = await startExample({ port: 0, database: "fixture" })
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme: "light"
    })
    const authTraffic: string[] = []
    page.on("request", (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith("/api/auth/") && request.method() !== "GET")
        authTraffic.push(pathname)
    })
    const home = `${app.origin}/`
    const response = await page.goto(home)
    expect(response?.status()).toBe(200)
    expect(page.url()).toBe(home)
    const header = page
      .getByRole("banner")
      .getByRole("button", { name: "Account" })
    const center = page
      .getByRole("main")
      .getByRole("button", { name: "Account" })
    await header.waitFor()
    await center.waitFor()
    expect(await header.getAttribute("id")).not.toBe(
      await center.getAttribute("id")
    )
    await header.press("ArrowDown")
    const signIn = page.getByRole("menuitem", { name: "Sign In", exact: true })
    const signUp = page.getByRole("menuitem", { name: "Sign Up", exact: true })
    await signIn.waitFor()
    expect(await signIn.getAttribute("href")).toBe("/auth/sign-in")
    expect(await signUp.getAttribute("href")).toBe("/auth/sign-up")
    expect(
      await page
        .getByRole("menuitem", { name: "Sign Out", exact: true })
        .count()
    ).toBe(0)
    const dark = page.getByRole("tab", { name: "Dark", exact: true })
    const light = page.getByRole("tab", { name: "Light", exact: true })
    const system = page.getByRole("tab", { name: "System", exact: true })
    const waitForFocus = async (name: string) => {
      await page.waitForFunction((label) => {
        const focused = document.activeElement
        return (
          focused?.getAttribute("aria-label") === label ||
          focused?.textContent.trim() === label
        )
      }, name)
    }
    await waitForFocus("Sign In")
    await page.keyboard.press("ArrowDown")
    await waitForFocus("Sign Up")
    await page.keyboard.press("ArrowDown")
    await waitForFocus("System")
    await page.keyboard.press("ArrowRight")
    await waitForFocus("Light")
    await expect.poll(() => light.getAttribute("aria-selected")).toBe("true")
    await dark.click()
    expect(await page.locator("html").getAttribute("data-mode")).toBe("dark")
    expect(await dark.getAttribute("aria-selected")).toBe("true")
    await page.keyboard.press("Escape")
    await center.click()
    await dark.waitFor()
    const themeRow = page.getByRole("menuitem").filter({ hasText: "Theme" })
    const themeCaption = themeRow.getByText("Theme", { exact: true })
    const expectThemeRowFocused = async () => {
      expect(
        await themeRow.evaluate(
          (row) =>
            new Promise<boolean>((resolve) => {
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  resolve(document.activeElement === row)
                })
              })
            })
        )
      ).toBe(true)
    }
    await themeCaption.hover()
    await expectThemeRowFocused()
    await themeCaption.click()
    await expectThemeRowFocused()
    expect(await dark.getAttribute("aria-selected")).toBe("true")
    await page.reload()
    expect(await page.locator("html").getAttribute("data-mode")).toBe("dark")
    await header.click()
    await system.click()
    expect(await page.locator("html").getAttribute("data-mode")).toBe("light")
    await signUp.click()
    await page.waitForURL(`${home}auth/sign-up`)
    await header.click()
    await signIn.click()
    await page.waitForURL(`${home}auth/sign-in`)
    expect(authTraffic).toStrictEqual([])
  } finally {
    await browser.close()
    await app.close()
  }
}, 20_000)
