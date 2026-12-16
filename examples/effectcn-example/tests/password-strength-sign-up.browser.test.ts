import { localization } from "@better-auth-ui/effect-ui"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

const copy = localization.auth
const strongDraft = "Qxmzpt91!k#R"
const weakDraft = "aaaaaaaa"

it.each([
  { path: "/auth/sign-up", alert: copy.passwordCompromised },
  { path: "/auth/sign-up?t11=direct", alert: copy.passwordCompromised }
])(
  "$path scores drafts locally and still submits a policy-valid weak password",
  async ({ path, alert }) => {
    const example = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      const pending = Promise.withResolvers<undefined>()
      try {
        const page = await browser.newPage({ serviceWorkers: "block" })
        const requests: string[] = []
        const external: string[] = []
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))
        await page.route("**/*", async (route) => {
          const request = route.request()
          const url = new URL(request.url())
          if (url.origin !== example.origin) {
            external.push(url.origin)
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

          await pending.promise
          return route.fulfill({
            status: 400,
            json: { code: "PASSWORD_COMPROMISED", message: "synthetic" }
          })
        })
        const address = new URL(path, example.origin).href
        expect((await page.goto(address))?.status()).toBe(200)
        const form = page.getByRole("form", { name: copy.signUp })
        const password = form.getByLabel(copy.password, { exact: true })
        const submit = form.getByRole("button", { name: copy.signUp })
        await password.waitFor()
        const meter = form.locator('[data-slot="password-strength-meter"]')
        expect(await meter.count()).toBe(1)
        expect(await meter.isHidden()).toBe(true)
        const status = meter.locator('[aria-live="polite"][aria-atomic="true"]')
        expect(await status.textContent()).toBe("")
        expect(
          await meter.locator('div[aria-hidden="true"] > span').count()
        ).toBe(4)

        // Cover change-only edits (for example autofill), not just input events.
        await password.evaluate((input, draft) => {
          if (!(input instanceof HTMLInputElement))
            throw new TypeError("Expected input")
          input.value = draft
          input.dispatchEvent(new Event("change", { bubbles: true }))
        }, strongDraft)
        await meter.waitFor({ state: "visible" })
        expect(await status.textContent()).toBe(
          `${copy.passwordStrength}: ${copy.passwordStrong}`
        )
        expect(await meter.locator('[data-filled="strong"]').count()).toBe(4)
        const appearance = await status.evaluate((label) => {
          const bars = label.parentElement?.firstElementChild
          const level = label.querySelector(
            '[data-slot="password-strength-rating"]'
          )
          return {
            gap: bars
              ? label.getBoundingClientRect().top -
                bars.getBoundingClientRect().bottom
              : null,
            labelWeight: getComputedStyle(label).fontWeight,
            level: level?.textContent ?? null,
            levelWeight: level ? getComputedStyle(level).fontWeight : null,
            levelUsesForeground: level
              ? getComputedStyle(level).color !== getComputedStyle(label).color
              : false
          }
        })
        expect(appearance).toStrictEqual({
          gap: 6,
          labelWeight: "400",
          level: copy.passwordStrong,
          levelWeight: "500",
          levelUsesForeground: true
        })
        await password.fill("")
        expect(await meter.isHidden()).toBe(true)
        expect(await status.textContent()).toBe("")
        expect(await meter.locator("[data-filled]").count()).toBe(0)

        await form.getByLabel(copy.name, { exact: true }).fill("Synthetic Name")
        await form
          .getByLabel(copy.email, { exact: true })
          .fill("synthetic@example.test")
        await form
          .getByLabel("Username", { exact: true })
          .fill("synthetic.user")
        await password.fill(weakDraft)
        const weakStatus = `${copy.passwordStrength}: ${copy.passwordWeak}`
        expect(await status.textContent()).toBe(weakStatus)
        expect(await meter.locator('[data-filled="weak"]').count()).toBe(1)
        expect(await password.getAttribute("value")).toBeNull()
        const clientState = await page.evaluate(() =>
          JSON.stringify({
            history: history.state,
            local: Object.entries(localStorage),
            session: Object.entries(sessionStorage)
          })
        )
        expect(clientState).not.toContain(strongDraft)
        expect(clientState).not.toContain(weakDraft)
        expect(requests).toStrictEqual([])
        expect(await submit.isEnabled()).toBe(true)
        await submit.click()
        await expect
          .poll(() => requests)
          .toEqual(["POST /api/auth/sign-up/email"])
        expect(await submit.getAttribute("aria-busy")).toBe("true")
        expect(await submit.isDisabled()).toBe(true)
        expect(await password.getAttribute("type")).toBe("password")
        expect(await status.textContent()).toBe(weakStatus)

        pending.resolve(undefined)
        const issue = form.getByRole("alert")
        expect(await issue.textContent()).toBe(alert)
        expect(await submit.isEnabled()).toBe(true)
        expect(page.url()).toBe(address)

        const checkDetachedForm = async () => {
          // This route unmounts Sign Up in the same document. Retain the old
          // nodes to test that neither native listener runs after unmount.
          const oldForm = await form.evaluateHandle((element) => element)
          await page
            .getByRole("link", { name: copy.signIn, exact: true })
            .click()
          await form.waitFor({ state: "detached" })
          const detached = await oldForm.evaluate((element, draft) => {
            const input = element.querySelector<HTMLInputElement>(
              'input[autocomplete="new-password"]'
            )
            if (!input) throw new Error("Expected detached password input")
            input.value = draft
            input.dispatchEvent(new Event("input"))
            input.dispatchEvent(new Event("change"))
            return {
              connected: input.isConnected,
              status: element.querySelector('[aria-live="polite"]')?.textContent
            }
          }, strongDraft)
          expect(detached).toStrictEqual({
            connected: false,
            status: weakStatus
          })
          await oldForm.dispose()
        }
        if (path === "/auth/sign-up") await checkDetachedForm()
        expect(external).toStrictEqual([])
        expect(errors).toStrictEqual([])
      } finally {
        pending.resolve(undefined)
        await browser.close()
      }
    } finally {
      await example.close()
    }
  },
  30_000
)
