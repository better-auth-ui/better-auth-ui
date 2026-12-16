import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it("a successful anonymous POST without retaining cookies does not establish a browser session", async () => {
  const site = await startExample({
    port: 0,
    database: "fixture",
    anonymousOptions: {},
    renderAuthDocument: () => Promise.resolve('<main id="app"></main>')
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      await page.goto(`${site.origin}/auth/sign-in`)
      const result = await page.evaluate(async () => {
        const response = await fetch("/api/auth/sign-in/anonymous", {
          method: "POST",
          mode: "same-origin",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        })
        const session = await fetch(
          "/api/auth/get-session?disableCookieCache=true",
          { mode: "same-origin" }
        )
        const body: unknown = await response.json()
        return {
          status: response.status,
          guestReturned:
            typeof body === "object" &&
            body !== null &&
            "user" in body &&
            typeof body.user === "object" &&
            body.user !== null &&
            "isAnonymous" in body.user &&
            body.user.isAnonymous === true,
          sessionStatus: session.status,
          sessionAbsent: (await session.json()) === null
        }
      })
      expect(result).toStrictEqual({
        status: 200,
        guestReturned: true,
        sessionStatus: 200,
        sessionAbsent: true
      })
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
})
