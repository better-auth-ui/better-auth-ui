import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { startExample, fixture } from "../server/example"
import { seededPhoneNumber } from "../server/fixture-phone-number"

it.each([false, true])(
  "recovers through the exact registered routes without signing in (custom=%s)",
  async (custom) => {
    const number = seededPhoneNumber
    let code = ""
    const app = await startExample({
      database: "fixture",
      port: 0,
      phoneNumberOptions: {
        signIn: false,
        passwordSignIn: custom,
        passwordReset: true,
        ...(custom && {
          path: "mobile",
          forgotPasswordPath: "mobile-help",
          resetPasswordPath: "mobile-reset"
        }),
        capture: () => {},
        capturePasswordReset: (delivery) => {
          code = delivery.code
        }
      }
    })
    onTestFinished(app.close)
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    onTestFinished(() => browser.close())
    const page = await browser.newPage()
    const forgot = custom ? "mobile-help" : "phone-number-forgot-password"
    const reset = custom ? "mobile-reset" : "phone-number-reset-password"
    const href = (segment: string) => `${app.origin}/auth/${segment}`
    const signIn = href(custom ? "mobile" : "sign-in")
    const current = async (): Promise<unknown> =>
      (
        await page.request.get(
          `${app.origin}/api/auth/get-session?disableCookieCache=true`
        )
      ).json()
    await page.goto(href(forgot))
    const registered = await page.evaluate(() => {
      const options: unknown = JSON.parse(
        document.querySelector<HTMLElement>("#app")?.dataset[
          "phoneNumberPlugin"
        ] ?? "null"
      )
      return (
        !!options &&
        typeof options === "object" &&
        "forgotPasswordPath" in options &&
        options.forgotPasswordPath === "mobile-help" &&
        "resetPasswordPath" in options &&
        options.resetPasswordPath === "mobile-reset"
      )
    })
    expect(registered, "custom recovery paths in the served document").toBe(
      custom
    )
    await page.getByLabel("Phone number", { exact: true }).fill(number)
    expect(
      await page
        .getByRole("link", { name: "Sign In", exact: true })
        .getAttribute("href")
    ).toBe(new URL(signIn).pathname)
    await page.getByRole("button", { name: "Send code" }).click()
    await page.waitForURL(href(reset))
    await page.reload()
    const digits = page.locator('input[inputmode="numeric"]')
    await digits.first().waitFor()
    expect(page.url()).toBe(href(reset))
    expect(await page.getByLabel("Phone number", { exact: true }).count()).toBe(
      0
    )
    expect(await current()).toBeNull()
    expect(/^\d{6}$/u.test(code)).toBe(true)
    const enter = async (value: string) => {
      for (let index = 0; index < value.length; index++) {
        await digits.nth(index).focus()
        await page.keyboard.insertText(value.charAt(index))
      }
    }
    const newPassword = `${fixture.password}-changed`
    await enter(code === "000000" ? "111111" : "000000")
    await page.getByLabel("New password", { exact: true }).fill(newPassword)
    const button = page.getByRole("button", {
      name: "Reset password",
      exact: true
    })
    await button.click()
    await page.getByRole("alert").waitFor()
    expect(page.url()).toBe(href(reset))
    expect(await current()).toBeNull()
    await enter(code)
    await button.click()
    await page.waitForURL(signIn)
    expect(await current()).toBeNull()
    await page.goto(href(reset))
    await page.getByLabel("Phone number", { exact: true }).waitFor()
    const login = async (password: string) =>
      page.request.post(`${app.origin}/api/auth/sign-in/email`, {
        data: { email: fixture.email, password },
        headers: { Origin: app.origin }
      })
    expect((await login(fixture.password)).status()).toBe(401)
    expect((await login(newPassword)).ok()).toBe(true)
  }
)

it.each([false, true])(
  "denies recovery documents for absent or disabled plugins (registered=%s)",
  async (registered) => {
    const app = await startExample({
      database: "fixture",
      port: 0,
      ...(registered && {
        phoneNumberOptions: { capture: () => {}, passwordReset: false }
      })
    })
    onTestFinished(app.close)
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    onTestFinished(() => browser.close())
    const page = await browser.newPage()
    await page.goto(`${app.origin}/auth/sign-in`)
    for (const segment of [
      "phone-number-forgot-password",
      "phone-number-reset-password"
    ]) {
      const denied = await page.evaluate(async (candidate) => {
        const response = await fetch(`/auth/${candidate}`, {
          redirect: "manual"
        })
        const document = new DOMParser().parseFromString(
          await response.text(),
          "text/html"
        )
        return { status: response.status, forms: document.forms.length }
      }, segment)
      expect(denied).toStrictEqual({ status: 404, forms: 0 })
    }
  }
)
