import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example.ts"
import { startExampleSite } from "../server/run.ts"

async function verifySiteMailbox() {
  if (process.env["DEBUG"] || process.env["PWDEBUG"])
    throw new Error("Disable debugging for private SMTP tests")
  const site = await startExampleSite({
    port: 0,
    dev: false,
    inspect: false,
    database: "fixture"
  })
  try {
    for (const path of ["magic-link", "magic-link-sent"])
      expect((await fetch(`${site.origin}/auth/${path}`)).status).toBe(200)
    expect((await fetch(`${site.origin}/auth/verify-email-link`)).status).toBe(
      404
    )
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({ serviceWorkers: "block" })
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === site.origin
          ? route.continue()
          : route.abort()
      )
      await page.goto(`${site.origin}/auth/sign-in`)
      await page.getByRole("link", { name: "Continue with Magic Link" }).click()
      const email = "magic-link@example.test"
      await page.getByLabel("Email", { exact: true }).fill(email)
      await page.getByRole("button", { name: "Send Magic Link" }).click()
      await page.waitForURL(`${site.origin}/auth/magic-link-sent`)
      await page.getByRole("status").filter({ hasText: email }).waitFor()
      const session = async () => {
        const res = await page.request.get(
          `${site.origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`
        )
        expect(res.status()).toBe(200)
        const data: unknown = await res.json()
        if (data === null) return null
        if (typeof data === "object" && "session" in data && "user" in data) {
          const { session: active, user } = data
          if (
            typeof active === "object" &&
            active &&
            "id" in active &&
            typeof active.id === "string" &&
            "userId" in active &&
            typeof user === "object" &&
            user &&
            "id" in user &&
            active.userId === user.id &&
            "email" in user &&
            user.email === email &&
            "emailVerified" in user &&
            user.emailVerified === true
          )
            return active.id
        }
        throw new Error("Unexpected SMTP recipient session")
      }
      expect(Object.is(await session(), null)).toBe(true)
      const delivered = site.localMagicLink?.takeLink()
      if (!delivered) throw new Error("Missing locally delivered MIME")
      try {
        await page.goto(delivered)
        await page.waitForURL(`${site.origin}/settings/account`)
      } catch {
        throw new Error("Private link navigation failed")
      }
      const first = await session()
      expect(typeof first).toBe("string")
      await page.reload()
      expect(Object.is(await session(), first)).toBe(true)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}

it("signs in through the site SMTP inbox", verifySiteMailbox, 30_000)

it.each([
  { database: "neon" as const, publicOrigin: "http://127.0.0.1:3100" },
  { database: "fixture" as const, publicOrigin: "http://example.test:3100" }
])("rejects unsafe site placement: %j", async (placement) => {
  await expect(
    startExample({
      ...placement,
      port: 0,
      siteMagicLinkDelivery: () => undefined
    }).then((site) => site.close())
  ).rejects.toThrow(
    "Magic Link requires a direct disposable fixture and a private receiver."
  )
})
