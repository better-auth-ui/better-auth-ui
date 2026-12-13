import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

it("keeps the fixture session on navigation and signs out only after explicit activation", async () => {
  const example = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const signIn = `${example.origin}/auth/sign-in`
      const signOut = `${example.origin}/auth/sign-out`
      const account = `${example.origin}/settings/account`
      const endpoint = `${example.origin}/api/auth/sign-out`
      const session = `${example.origin}/api/auth/get-session?disableRefresh=true&disableCookieCache=true`
      const readSession = async () => {
        const response = await page.request.get(session)
        expect(response.status()).toBe(200)
        return (await response.json()) as { session: { id: string } } | null
      }

      expect(await readSession()).toBeNull()
      await page.goto(signIn)
      await page.getByLabel("Username", { exact: true }).fill(fixture.email)
      await page.getByLabel("Password", { exact: true }).fill(fixture.password)
      await page.getByRole("button", { name: "Sign In", exact: true }).click()
      await page.waitForURL(account)
      const sessionId = (await readSession())?.session.id
      expect(globalThis.Boolean(sessionId)).toBe(true)

      const read = await page.request.get(signOut)
      expect(read.status()).toBe(200)
      expect(read.headers()["set-cookie"]).toBeUndefined()
      expect((await page.request.get(endpoint)).status()).toBe(404)
      expect(Object.is((await readSession())?.session.id, sessionId)).toBe(true)
      const foreignOrigin = await page.request.post(endpoint, {
        headers: { Origin: "https://foreign.example.test" },
        data: {}
      })
      expect(foreignOrigin.status()).toBe(403)
      expect(foreignOrigin.headers()["set-cookie"]).toBeUndefined()
      expect(Object.is((await readSession())?.session.id, sessionId)).toBe(true)
      const link = page.getByRole("link", { name: "Sign Out", exact: true })
      expect(await link.getAttribute("href")).toBe("/auth/sign-out")

      const methods: string[] = []
      page.on("request", (request) => {
        if (request.url() === endpoint) methods.push(request.method())
      })
      await page.route(endpoint, (route) => route.abort())
      await link.click()
      await page.waitForURL(signOut, { waitUntil: "networkidle" })
      expect(methods).toStrictEqual([])
      expect(Object.is((await readSession())?.session.id, sessionId)).toBe(true)
      const activate = page.getByRole("button", {
        name: "Sign Out",
        exact: true
      })
      await activate.press("Enter")
      const error = page.getByRole("alert")
      await error.waitFor()
      expect(await error.textContent()).toBe("Could not confirm sign-out.")
      expect(page.url()).toBe(signOut)
      expect(methods).toStrictEqual(["POST"])
      expect(Object.is((await readSession())?.session.id, sessionId)).toBe(true)
      expect(
        (await page.request.get(account, { maxRedirects: 0 })).status()
      ).toBe(200)

      await page.unroute(endpoint)
      await page.reload({ waitUntil: "networkidle" })
      expect(methods).toStrictEqual(["POST"])
      expect(Object.is((await readSession())?.session.id, sessionId)).toBe(true)
      const posted = page.waitForResponse(endpoint)
      await activate.click()
      expect((await posted).status()).toBe(200)
      await page.waitForURL(signIn)
      expect(methods).toStrictEqual(["POST", "POST"])
      expect(await readSession()).toBeNull()
      await page.goto(account)
      expect(page.url()).toBe(signIn)
      await page.reload()
      expect(page.url()).toBe(signIn)
      const denied = await page.request.get(account, { maxRedirects: 0 })
      expect(denied.status()).toBe(303)
      expect(denied.headers()["location"]).toBe("/auth/sign-in")
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
}, 30_000)
