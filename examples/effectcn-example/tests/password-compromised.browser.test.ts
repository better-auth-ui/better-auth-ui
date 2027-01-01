import { localization } from "@better-auth-ui/effect-ui"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"
import { publicNavigationMeta } from "../src/public-navigation-meta"

const exactCode = "PASSWORD_COMPROMISED"
const directPath = "/auth/sign-up?t11=direct"
const genericCopy = "Could not confirm sign-up."
const providerCopy = "synthetic provider detail"

it.each([
  { name: "direct exact code", path: directPath, code: exactCode, field: true },
  {
    name: "direct near-miss code",
    path: directPath,
    code: `${exactCode}_OTHER`,
    field: false
  },
  {
    name: "routed exact code",
    path: "/auth/sign-up",
    code: exactCode,
    field: true
  },
  {
    name: "routed near-miss code",
    path: "/auth/sign-up",
    code: `${exactCode}_OTHER`,
    field: false
  }
])(
  "$name keeps the expected Sign Up error presentation",
  async ({ path, code, field }) => {
    const example = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const requests: string[] = []
        const errors: string[] = []
        const external: string[] = []
        const signUpUrl = new URL(path, example.origin).href
        page.on("pageerror", (error) => errors.push(error.message))
        await page.route("**/*", (route) => {
          const request = route.request()
          const url = new URL(request.url())
          if (url.origin !== example.origin) {
            external.push(url.href)
            return route.abort()
          }
          if (!url.pathname.startsWith("/api/auth/")) {
            return route.continue()
          }

          requests.push(`${request.method()} ${url.pathname}`)
          if (
            request.method() !== "POST" ||
            url.pathname !== "/api/auth/sign-up/email"
          ) {
            return route.abort()
          }

          return route.fulfill({
            status: 400,
            json: { code, message: providerCopy }
          })
        })
        expect((await page.goto(signUpUrl))?.status()).toBe(200)
        expect(
          await page
            .locator(`meta[name="${publicNavigationMeta.name}"]`)
            .count()
        ).toBe(path === directPath ? 0 : 1)
        const form = page.getByRole("form", { name: "Sign Up" })
        const password = form.getByLabel("Password", { exact: true })
        const submit = form.getByRole("button", { name: "Sign Up" })
        await form.getByLabel("Name", { exact: true }).fill("Synthetic Name")
        await form
          .getByLabel("Email", { exact: true })
          .fill("synthetic@example.test")
        await form
          .getByLabel("Username", { exact: true })
          .fill("synthetic.user")
        await password.fill("synthetic-password-42")
        await submit.click()

        const alert = form.getByRole("alert")
        const closeToast = page.getByRole("button", {
          name: "Close",
          exact: true
        })
        const checkToast = async () => {
          await closeToast.waitFor({ state: "visible", timeout: 3000 })
          expect(await closeToast.count()).toBe(1)
          expect(
            await page.getByText(genericCopy, { exact: true }).count()
          ).toBe(1)
          expect(await alert.count()).toBe(0)
          expect(
            await closeToast.evaluate((node) => document.activeElement !== node)
          ).toBe(true)
          await closeToast.click()
          await closeToast.waitFor({ state: "hidden" })
        }
        const checkInlineAlert = async () => {
          await alert.waitFor({ state: "visible", timeout: 3000 })
          expect(await alert.textContent()).toBe(
            field ? localization.auth.passwordCompromised : genericCopy
          )
          expect(await alert.count()).toBe(1)
          expect(await closeToast.count()).toBe(0)
        }
        await (path !== directPath && !field ? checkToast : checkInlineAlert)()
        expect(await password.getAttribute("aria-invalid")).toBe(
          field ? "true" : null
        )
        expect(await submit.isEnabled()).toBe(true)
        expect(page.url()).toBe(signUpUrl)
        expect(await page.locator("body").textContent()).not.toContain(
          providerCopy
        )
        const editInvalidPassword = async () => {
          const alertId = await alert.getAttribute("id")
          expect(alertId).toBeTruthy()
          expect(
            (await password.getAttribute("aria-describedby"))?.split(/\s+/u)
          ).toContain(alertId)
          await password.fill("synthetic-edited-42")
          await alert.waitFor({ state: "detached" })
          expect(await password.getAttribute("aria-invalid")).toBeNull()
        }
        if (field) await editInvalidPassword()
        expect(requests).toStrictEqual(["POST /api/auth/sign-up/email"])
        expect(errors).toStrictEqual([])
        expect(external).toStrictEqual([])
      } finally {
        await browser.close()
      }
    } finally {
      await example.close()
    }
  },
  30_000
)
