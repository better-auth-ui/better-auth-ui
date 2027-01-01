import { Array } from "effect"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

it("navigates public pages and browser history without replacing the document or header", async () => {
  const app = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({ colorScheme: "light" })
      await page.goto(app.origin)
      const header = page.getByRole("banner")
      const main = page.getByRole("main")
      const account = header.getByRole("button", {
        name: "Account",
        exact: true
      })
      const center = main.getByRole("button", { name: "Account", exact: true })
      await center.waitFor()
      await account.click()
      await page.getByRole("tab", { name: "Dark", exact: true }).click()
      await page.keyboard.press("Escape")
      await expect
        .poll(() => account.getAttribute("aria-expanded"))
        .toBe("false")
      await expect
        .poll(() =>
          account.evaluate((button) => document.activeElement === button)
        )
        .toBe(true)
      await page.evaluate(() => {
        Reflect.set(
          document,
          "initialExampleHeader",
          document.querySelector("header")
        )
      })

      const requests: string[] = []
      const writes: string[] = []
      page.on("request", (request) => {
        const { pathname } = new URL(request.url())
        if (request.resourceType() === "document") requests.push(pathname)
        if (request.method() === "POST") writes.push(pathname)
      })
      const expectPage = async ({
        path,
        form
      }: {
        readonly path: string
        readonly form: string
      }) => {
        await page.waitForURL(app.origin + path)
        await main.getByRole("form", { name: form, exact: true }).waitFor()
        expect(
          await page.evaluate(
            () =>
              Reflect.get(document, "initialExampleHeader") ===
              document.querySelector("header")
          )
        ).toBe(true)
        expect(await page.locator("html").getAttribute("data-mode")).toBe(
          "dark"
        )
      }

      await account.press("ArrowDown")
      const signIn = page.getByRole("menuitem", {
        name: "Sign In",
        exact: true
      })
      await signIn.waitFor()
      await expect
        .poll(() => signIn.evaluate((link) => document.activeElement === link))
        .toBe(true)
      await page.keyboard.press("Enter")
      await expectPage({ path: "/auth/sign-in", form: "Sign In" })
      expect(await center.count()).toBe(0)
      await main.getByRole("link", { name: "Sign Up", exact: true }).click()
      await expectPage({ path: "/auth/sign-up", form: "Sign Up" })
      await page.goBack()
      await expectPage({ path: "/auth/sign-in", form: "Sign In" })
      await page.goBack()
      await page.waitForURL(`${app.origin}/`)
      await center.waitFor()
      expect(
        await page.evaluate(
          () =>
            Reflect.get(document, "initialExampleHeader") ===
            document.querySelector("header")
        )
      ).toBe(true)
      await center.click()
      expect(
        await page
          .getByRole("tab", { name: "Dark", exact: true })
          .getAttribute("aria-selected")
      ).toBe("true")
      await page.keyboard.press("Escape")
      await page.goForward()
      await expectPage({ path: "/auth/sign-in", form: "Sign In" })
      await page.goForward()
      await expectPage({ path: "/auth/sign-up", form: "Sign Up" })
      await main.getByRole("link", { name: "Sign In", exact: true }).click()
      await expectPage({ path: "/auth/sign-in", form: "Sign In" })
      await header.getByRole("link", { name: "Home", exact: true }).click()
      await page.waitForURL(`${app.origin}/`)
      await center.waitFor()
      expect(
        await page.evaluate(
          () =>
            Reflect.get(document, "initialExampleHeader") ===
            document.querySelector("header")
        )
      ).toBe(true)
      expect(requests).toStrictEqual([])
      expect(writes).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}, 30_000)

it("loads the server-issued Sign In document in the opt-in recovery fixture", async () => {
  const app = await startExample({
    port: 0,
    database: "fixture",
    capturePasswordRecoveryOtp: () => undefined
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      await page.goto(app.origin)
      const signIn = `${app.origin}/auth/sign-in`
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Account", exact: true })
        .click()
      const [document] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === signIn &&
            response.request().resourceType() === "document"
        ),
        page.getByRole("menuitem", { name: "Sign In", exact: true }).click()
      ])
      expect(document.status()).toBe(200)
      const recovery = page
        .getByRole("main")
        .getByRole("link", { name: "Forgot password?", exact: true })
      expect(await recovery.getAttribute("href")).toBe(
        "/auth/password-recovery-otp"
      )
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}, 20_000)

it("marks only clean guest documents for routing and preserves signed-in Home", async () => {
  const app = await startExample({ port: 0, database: "fixture" })
  try {
    const marker = 'name="effect-ui-kit-example-public-navigation"'
    for (const path of ["/", "/auth/sign-in", "/auth/sign-up"]) {
      const response = await fetch(`${app.origin}${path}`)
      expect(response.status).toBe(200)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(await response.text()).toContain(marker)
    }
    for (const path of ["/?source=example", "/auth/sign-in?source=example"]) {
      const response = await fetch(`${app.origin}${path}`)
      expect(response.status).toBe(200)
      expect(await response.text()).not.toContain(marker)
    }
    const protectedPage = await fetch(`${app.origin}/settings/account`, {
      redirect: "manual"
    })
    expect(protectedPage.status).toBe(303)
    expect(protectedPage.headers.get("location")).toBe("/auth/sign-in")

    const login = await fetch(`${app.origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: app.origin },
      body: JSON.stringify({ email: fixture.email, password: fixture.password })
    })
    expect(login.status).toBe(200)
    await login.body?.cancel()
    const cookie = Array.map(
      login.headers.getSetCookie(),
      (value) => value.split(";")[0]
    ).join("; ")
    expect(cookie).not.toBe("")
    const home = await fetch(app.origin, { headers: { Cookie: cookie } })
    expect(home.status).toBe(200)
    const html = await home.text()
    expect(html).toContain("data-account-profile=")
    expect(html).not.toContain(marker)
  } finally {
    await app.close()
  }
})
