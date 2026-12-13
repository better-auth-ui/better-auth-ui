import { localization } from "@better-auth-ui/effect-ui"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

const notice = "Could not confirm sign-up."
const signupPost = "POST /api/auth/sign-up/email"

it("scopes notices and pending Username Sign Up attempts to the active route", async () => {
  const app = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    const release = Promise.withResolvers<undefined>()
    try {
      const page = await browser.newPage()
      const requests: string[] = []
      const documentPaths: string[] = []
      const errors: string[] = []
      const held = Promise.withResolvers<undefined>()
      const responded = Promise.withResolvers<undefined>()
      page.on("pageerror", (error) => errors.push(error.message))
      page.on("request", (request) => {
        if (request.resourceType() === "document") {
          documentPaths.push(new URL(request.url()).pathname)
        }
      })
      await page.route("**/*", async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (
          url.origin === app.origin &&
          !url.pathname.startsWith("/api/auth/")
        ) {
          await route.continue()
          return
        }
        const entry = `${request.method()} ${url.pathname}`
        requests.push(entry)
        if (url.origin !== app.origin || entry !== signupPost) {
          await route.abort()
          return
        }

        if (requests.length !== 3) {
          await route.fulfill({
            status: 400,
            json: { code: "SYNTHETIC_ERROR" }
          })
          return
        }
        held.resolve(undefined)
        await release.promise
        try {
          // A live attempt would now try to confirm the session.
          await route.fulfill({
            json: { user: { id: "late-user" }, token: "late-token" }
          })
        } finally {
          responded.resolve(undefined)
        }
      })

      await page.goto(`${app.origin}/auth/sign-in`)
      const main = page.getByRole("main")
      const signIn = main.getByRole("form", { name: "Sign In", exact: true })
      const signUp = main.getByRole("form", { name: "Sign Up", exact: true })
      const showSignUp = () => signUp.waitFor()
      const header = page.getByRole("banner")
      const home = header.getByRole("link", { name: "Home", exact: true })
      const close = page.getByRole("button", { name: "Close", exact: true })
      const submit = signUp.getByRole("button", {
        name: "Sign Up",
        exact: true
      })
      const inline = signUp.getByRole("alert")
      const password = signUp.getByLabel("Password", { exact: true })
      const username = signUp.getByLabel("Username", { exact: true })
      const fill = async () => {
        await signUp.getByLabel("Name", { exact: true }).fill("Synthetic Name")
        await signUp
          .getByLabel("Email", { exact: true })
          .fill("local@example.test")
        await username.fill("local.user")
        await password.fill("synthetic-password-42")
      }
      const expectNoToast = async () => {
        await close.waitFor({ state: "detached" })
        expect(await page.getByText(notice, { exact: true }).count()).toBe(0)
      }

      await main.getByRole("link", { name: "Sign Up", exact: true }).click()
      await showSignUp()
      await fill()
      await submit.click()
      await close.waitFor({ timeout: 3000 })
      expect(await close.count()).toBe(1)
      expect(await inline.count()).toBe(0)
      expect(requests).toStrictEqual([signupPost])

      // Even a locally invalid retry closes the previous attempt's notice.
      await password.fill("x".repeat(129))
      await submit.click()
      expect(await inline.textContent()).toBe(
        localization.auth.tooLong.replace("{{max}}", "128")
      )
      await expectNoToast()
      expect(requests).toStrictEqual([signupPost])

      await password.fill("synthetic-password-42")
      await username.fill("   ")
      await submit.click()
      expect(await inline.textContent()).toBe(notice)
      expect(await close.count()).toBe(0)
      expect(requests).toStrictEqual([signupPost])

      await username.fill("local.user")
      await submit.click()
      await close.waitFor()
      const account = header.getByRole("button", {
        name: "Account",
        exact: true
      })
      await account.click()
      await page.getByRole("tab", { name: "Dark", exact: true }).click()
      await page.keyboard.press("Escape")
      await expect
        .poll(() =>
          page.evaluate(() => document.documentElement.dataset["mode"])
        )
        .toBe("dark")
      expect(await close.count()).toBe(1)
      expect(await page.getByText(notice, { exact: true }).count()).toBe(1)
      await page.goBack()
      await signIn.waitFor()
      await expectNoToast()
      await page.goForward()
      await showSignUp()
      await expectNoToast()
      expect(requests).toStrictEqual([signupPost, signupPost])

      await fill()
      await submit.click()
      await held.promise
      expect(await submit.isDisabled()).toBe(true)
      // A second submit event while pending cannot start another write.
      await signUp.dispatchEvent("submit", { bubbles: true, cancelable: true })
      const aborted = page.waitForEvent("requestfailed", {
        predicate: (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/auth/sign-up/email",
        timeout: 5000
      })
      await page.goBack()
      await signIn.waitFor()
      await expectNoToast()
      await page.goForward()
      await showSignUp()
      await home.focus()
      release.resolve(undefined)
      await responded.promise
      expect((await aborted).failure()?.errorText).toBe("net::ERR_ABORTED")
      await expectNoToast()
      expect(
        await home.evaluate((node) => document.activeElement === node)
      ).toBe(true)
      expect(await submit.isEnabled()).toBe(true)
      expect(await username.inputValue()).toBe("")
      expect(await inline.count()).toBe(0)
      expect(page.url()).toBe(`${app.origin}/auth/sign-up`)
      expect(requests).toStrictEqual([signupPost, signupPost, signupPost])
      expect(documentPaths).toStrictEqual(["/auth/sign-in"])
      expect(errors).toStrictEqual([])
    } finally {
      release.resolve(undefined)
      await browser.close()
    }
  } finally {
    await app.close()
  }
}, 30_000)
