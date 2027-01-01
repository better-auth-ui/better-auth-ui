import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it.each([8, 128])(
  "registers with a %i-character password and keeps only its browser authorized after reload",
  async (length) => {
    const example = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const signUp = new URL("/auth/sign-up", example.origin).href
        const account = new URL("/settings/account", example.origin).href
        const endpoint = new URL("/api/auth/sign-up/email", example.origin).href
        const posts: string[] = []
        page.on("request", (request) => {
          if (request.method() === "POST") posts.push(request.url())
        })

        expect((await page.goto(signUp))?.status()).toBe(200)
        const form = page.getByRole("form", { name: "Sign Up" })
        const submit = form.getByRole("button", { name: "Sign Up" })
        const inputs = form.locator("input")
        const names = await inputs.evaluateAll((elements) =>
          elements.map((input) => input.getAttribute("name"))
        )
        expect(names).toStrictEqual(["name", "email", "username", "password"])
        const usernameInput = form.getByLabel("Username", { exact: true })
        expect(
          await usernameInput.evaluate((input: HTMLInputElement) => ({
            grouped: input.closest('[data-slot="input-group"]') !== null,
            type: input.type,
            placeholder: input.placeholder,
            minLength: input.minLength,
            maxLength: input.maxLength,
            autocomplete: input.autocomplete,
            required: input.required
          }))
        ).toStrictEqual({
          grouped: false,
          type: "text",
          placeholder: "username",
          minLength: 3,
          maxLength: 30,
          autocomplete: "username",
          required: true
        })
        expect(await form.locator('[data-align="inline-start"]').count()).toBe(
          0
        )
        const name = form.getByLabel("Name", { exact: true })
        await submit.click()
        expect(
          await name.evaluate((input) => input === document.activeElement)
        ).toBe(true)
        expect(posts).toStrictEqual([])
        const email = "browser-registration@example.test"
        const username = "browser.registration"
        await name.fill("Browser registration")
        await form.getByLabel("Email", { exact: true }).fill(email)
        await form.getByLabel("Username", { exact: true }).fill(username)
        const password = form.getByLabel("Password", { exact: true })
        const value = ` ${"x".repeat(length - 2)} `
        await password.fill(value)
        await form.getByRole("button", { name: "Show password" }).press("Enter")
        expect(await password.getAttribute("type")).toBe("text")
        const release = Promise.withResolvers<undefined>()
        await page.route(endpoint, async (route) => {
          await release.promise
          await route.continue()
        })
        try {
          await Promise.all([page.waitForRequest(endpoint), submit.click()])
          expect(await submit.getAttribute("aria-busy")).toBe("true")
          expect(await submit.isDisabled()).toBe(true)
          expect(await password.isDisabled()).toBe(true)
          expect.soft(await password.getAttribute("type")).toBe("password")
          expect(Object.is(await password.inputValue(), value)).toBe(true)
          const footer = page
            .locator("#app")
            .getByText("Sign In", { exact: true })
          expect(await footer.isVisible()).toBe(true)
          const footerState = await footer.evaluate((label: HTMLElement) => ({
            destination:
              label.closest("a, [href], [role=link], [role=button]") !== null,
            tabIndex: label.tabIndex
          }))
          expect.soft(footerState).toEqual({ destination: false, tabIndex: -1 })
          if (!footerState.destination) {
            await footer.click()
            await footer.press("Enter")
            await footer.click({ button: "middle" })
            await footer.click({ button: "right" })
          }
          expect(page.url()).toBe(signUp)
          expect(page.context().pages()).toHaveLength(1)
          await form.dispatchEvent("submit")
          expect(posts).toStrictEqual([endpoint])
        } finally {
          release.resolve(undefined)
        }
        await page.waitForURL(account)
        expect((await page.reload())?.status()).toBe(200)
        await page
          .getByRole("heading", { name: "Account", exact: true })
          .waitFor()

        const session = await page.request.get(
          new URL(
            "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
            example.origin
          ).href
        )
        expect(session.status()).toBe(200)
        const { user } = (await session.json()) as {
          user?: {
            email?: unknown
            username?: unknown
            emailVerified?: unknown
          }
        }
        expect(
          user?.email === email &&
            user.username === username &&
            user.emailVerified === false
        ).toBe(true)
        expect(posts).toStrictEqual([endpoint])

        const fresh = await browser.newPage()
        const denied = await fresh.request.get(account, { maxRedirects: 0 })
        expect(denied.status()).toBe(303)
        expect(denied.headers()["location"]).toBe("/auth/sign-in")
        await fresh.goto(account)
        expect(new URL(fresh.url()).pathname).toBe("/auth/sign-in")
      } finally {
        await browser.close()
      }
    } finally {
      await example.close()
    }
  },
  30_000
)

async function withSignUp(
  check: (page: Page, origin: string, requests: string[]) => Promise<void>
) {
  const example = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const requests: string[] = []
      page.on("request", (request) => {
        const { pathname } = new URL(request.url())
        if (request.method() === "POST" || pathname.startsWith("/api/auth/")) {
          requests.push(`${request.method()} ${pathname}`)
        }
      })
      expect(
        (
          await page.goto(new URL("/auth/sign-up", example.origin).href)
        )?.status()
      ).toBe(200)
      await check(page, example.origin, requests)
      expect(requests).toStrictEqual([])
      const denied = await page.request.get(
        new URL("/settings/account", example.origin).href,
        { maxRedirects: 0 }
      )
      expect(denied.status()).toBe(303)
      expect(denied.headers()["location"]).toBe("/auth/sign-in")
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
}

it(
  "reveals and remasks the same password and follows only the fixed Sign In footer",
  () =>
    withSignUp(async (page, origin, requests) => {
      const form = page.getByRole("form", { name: "Sign Up" })
      const password = form.getByLabel("Password", { exact: true })
      const value = " synthetic fixture "
      await form.getByLabel("Name", { exact: true }).fill("Synthetic name")
      await form
        .getByLabel("Email", { exact: true })
        .fill("synthetic@example.test")
      await form.getByLabel("Username", { exact: true }).fill("synthetic.user")
      const readTypingAssistance = () =>
        password.evaluate((input) => ({
          spellcheck: input.getAttribute("spellcheck"),
          autocorrect: input.getAttribute("autocorrect"),
          autocapitalize: input.getAttribute("autocapitalize")
        }))
      const disabledTypingAssistance = {
        spellcheck: "false",
        autocorrect: "off",
        autocapitalize: "none"
      }
      await password.fill(value)
      expect(await password.getAttribute("type")).toBe("password")
      const masked = await readTypingAssistance()
      const show = form.getByRole("button", {
        name: "Show password",
        exact: true
      })
      expect(await show.getAttribute("type", { timeout: 2000 })).toBe("button")
      await show.press("Enter")
      expect(await password.getAttribute("type")).toBe("text")
      const revealed = await readTypingAssistance()
      expect(Object.is(await password.inputValue(), value)).toBe(true)
      await form
        .getByRole("button", { name: "Hide password", exact: true })
        .click()
      expect(await password.getAttribute("type")).toBe("password")
      expect(Object.is(await password.inputValue(), value)).toBe(true)
      expect(new URL(page.url()).pathname).toBe("/auth/sign-up")
      expect(requests).toStrictEqual([])
      expect({
        masked,
        revealed,
        remasked: await readTypingAssistance()
      }).toStrictEqual({
        masked: disabledTypingAssistance,
        revealed: disabledTypingAssistance,
        remasked: disabledTypingAssistance
      })
      const footer = page.getByRole("link", { name: "Sign In", exact: true })
      expect(await footer.getAttribute("href")).toBe("/auth/sign-in")
      expect(
        await form.getByRole("link", { name: "Sign In", exact: true }).count()
      ).toBe(0)
      await footer.press("Enter")
      await page.waitForURL(new URL("/auth/sign-in", origin).href)
      await page.getByRole("form", { name: "Sign In" }).waitFor()
    }),
  30_000
)

it.each([128, 7])(
  "rejects 129 characters without an auth request and clears feedback when edited to %i",
  (length) =>
    withSignUp(async (page, _origin, requests) => {
      const form = page.getByRole("form", { name: "Sign Up" })
      const password = form.getByLabel("Password", { exact: true })
      const submit = form.getByRole("button", { name: "Sign Up" })
      await form.getByLabel("Name", { exact: true }).fill("Synthetic name")
      await form
        .getByLabel("Email", { exact: true })
        .fill("synthetic@example.test")
      await form.getByLabel("Username", { exact: true }).fill("synthetic.user")
      await password.pressSequentially("x".repeat(129))
      expect(await password.inputValue()).toHaveLength(129)
      await submit.click()
      const alert = form.getByRole("alert")
      await alert.waitFor({ state: "visible", timeout: 2000 })
      expect(await alert.textContent()).toBe("Must be at most 128 characters")
      expect(await password.getAttribute("aria-invalid")).toBe("true")
      expect(await password.inputValue()).toHaveLength(129)
      expect(await submit.isEnabled()).toBe(true)
      expect(requests).toStrictEqual([])
      if (length === 128) {
        await password.press("End")
        await password.press("Backspace")
      } else {
        await password.press("Control+a")
        await password.pressSequentially("x".repeat(length))
      }
      expect(await password.inputValue()).toHaveLength(length)
      expect.soft(await alert.count()).toBe(0)
      expect.soft(await password.getAttribute("aria-invalid")).toBeNull()
      expect(requests).toStrictEqual([])
      if (length === 7) await submit.click()
      expect(
        await password.evaluate(
          (input: HTMLInputElement) => input.validity.tooShort
        )
      ).toBe(length === 7)
      expect.soft(await alert.count()).toBe(0)
      expect(requests).toStrictEqual([])
      expect(new URL(page.url()).pathname).toBe("/auth/sign-up")
    }),
  30_000
)
