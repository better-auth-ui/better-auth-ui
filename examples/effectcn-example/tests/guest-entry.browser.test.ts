import { Schema } from "effect"
import { chromium, type Route } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it.each([
  ["/auth/sign-in?view=document", false],
  ["/auth/sign-in", true],
  ["/auth/sign-up?view=document", true],
  ["/auth/sign-up", false]
] as const)(
  "preserves the draft on guest failure and retries without submitting credentials: %s",
  async (entry, username) => {
    const app = await startExample({
      port: 0,
      database: "fixture",
      anonymousOptions: {
        localization: { continueAsGuest: "Enter as visitor" }
      },
      ...(!username && { usernameOptions: false as const })
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(4000)
        const writes: string[] = []
        page.on("request", (req) => {
          if (req.method() === "POST") writes.push(new URL(req.url()).pathname)
        })
        await page.goto(app.origin + entry)
        const form = page.getByRole("form")
        const field = form.getByRole("textbox").first()
        const draft = "sample@example.test"
        await field.fill(draft)
        const guest = form.getByRole("button", {
          name: "Enter as visitor",
          exact: true
        })
        expect(await guest.getAttribute("type")).toBe("button")
        expect(
          await guest.evaluate((el) => {
            const submit = el.closest("form")?.querySelector('[type="submit"]')
            return (
              submit &&
              [
                Node.DOCUMENT_POSITION_FOLLOWING,
                Node.DOCUMENT_POSITION_FOLLOWING +
                  Node.DOCUMENT_POSITION_CONTAINED_BY
              ].includes(submit.compareDocumentPosition(el))
            )
          })
        ).toBe(true)
        const endpoint = "/api/auth/sign-in/anonymous"
        const held = Promise.withResolvers<Route>()
        await page.route(
          `**${endpoint}`,
          (route) => {
            held.resolve(route)
          },
          {
            times: 1
          }
        )
        await guest.click()
        const first = await held.promise
        await guest.dispatchEvent("click")
        expect(await guest.isDisabled()).toBe(true)
        await first.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"message":"unavailable"}'
        })
        await form
          .getByRole("alert")
          .filter({ hasText: "Could not confirm guest sign-in." })
          .waitFor()
        expect(await field.inputValue()).toBe(draft)
        expect(page.url()).toBe(app.origin + entry)
        await guest.click()
        await page.waitForURL(`${app.origin}/settings/account`)
        expect(writes).toStrictEqual([endpoint, endpoint])
        const session = await page.request.get(
          `${app.origin}/api/auth/get-session?disableCookieCache=true`
        )
        expect(
          Schema.is(
            Schema.Struct({
              user: Schema.Struct({ isAnonymous: Schema.Literal(true) })
            })
          )(await session.json())
        ).toBe(true)
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  30_000
)

it("stays on signup after a successful guest POST without a session", async () => {
  const app = await startExample({
    port: 0,
    database: "fixture",
    anonymousOptions: {}
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(4000)
      const entry = `${app.origin}/auth/sign-up`
      await page.goto(entry)
      await page.route("**/api/auth/get-session*", (route) =>
        route.fulfill({ json: null })
      )
      const post = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/auth/sign-in/anonymous") &&
          r.request().method() === "POST"
      )
      await page.getByRole("button", { name: "Continue as guest" }).click()
      expect((await post).ok()).toBe(true)
      await page
        .getByRole("alert")
        .filter({ hasText: "Could not confirm guest sign-in." })
        .waitFor()
      expect(page.url()).toBe(entry)
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
})
