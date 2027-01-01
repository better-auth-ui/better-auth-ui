import { chromium } from "playwright"
import { expect, it, onTestFinished, vi } from "vitest"
import type * as database from "../server/database.ts"

vi.mock("../server/database.ts", async (original) => {
  const { memoryAdapter } = await import("better-auth/adapters/memory")
  return {
    ...(await original<typeof database>()),
    openNeon: () =>
      memoryAdapter({
        user: [],
        account: [],
        session: [],
        verification: [],
        organization: [],
        member: [],
        team: [],
        teamMember: [],
        invitation: [],
        apikey: [],
        passkey: [],
        twoFactor: []
      })
  }
})

vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      sendMail: () => {
        throw new Error("Unexpected mail")
      }
    })
  }
}))

it.each([false, true])(
  "preserves alternative sign-in destinations and reflects GitHub availability (%s)",
  async (enabled) => {
    vi.stubEnv("BETTER_AUTH_SECRET", "offline-only-synthetic-example-secret")
    vi.stubEnv("GITHUB_CLIENT_ID", enabled ? "synthetic-client" : undefined)
    vi.stubEnv("GITHUB_CLIENT_SECRET", enabled ? "synthetic-secret" : undefined)
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const { startExample } = await import("../server/example.ts")
    const site = await startExample({ database: "neon", port: 0 })
    onTestFinished(() => site.close())
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    onTestFinished(() => browser.close())
    const page = await browser.newPage()
    await page.route("**/*", async (route) => {
      if (new URL(route.request().url()).origin === site.origin)
        await route.continue()
      else await route.abort()
    })
    const query = "?redirectTo=%2Fsettings%2Fsecurity"
    const app = page.locator("#app")
    for (const path of ["sign-up", "magic-link", "sign-in"]) {
      await page.goto(`${site.origin}/auth/${path}${query}`, {
        waitUntil: "networkidle"
      })
      expect(await app.innerText()).not.toBe("")
      expect(await app.getByRole("button", { name: /GitHub/u }).count()).toBe(
        enabled ? 1 : 0
      )
    }
    for (const [label, path] of [
      ["Magic Link", "magic-link"],
      ["Email Code", "email-otp"]
    ] as const) {
      const link = app.getByRole("link", { name: `Continue with ${label}` })
      expect(await link.getAttribute("href")).toBe(`/auth/${path}${query}`)
    }
    if (!enabled) return
    {
      await page.route(`${site.origin}/api/auth/sign-in/social`, (route) =>
        route.fulfill({ json: { redirect: false } })
      )
      const request = page.waitForRequest(
        `${site.origin}/api/auth/sign-in/social`
      )
      await app.getByRole("button", { name: /GitHub/u }).click()
      expect((await request).postDataJSON()).toMatchObject({
        provider: "github",
        callbackURL: "/settings/security"
      })
    }
  },
  30_000
)

it("signs in through the public form and loads each protected settings destination", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "offline-only-synthetic-example-secret")
  vi.stubEnv("GITHUB_CLIENT_ID", undefined)
  vi.stubEnv("GITHUB_CLIENT_SECRET", undefined)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const { startExample, fixture } = await import("../server/example.ts")
  const site = await startExample({ database: "neon", port: 0 })
  onTestFinished(() => site.close())
  const browser = await chromium.launch({
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const failures: string[] = []
  page.on("pageerror", (e) => failures.push(e.name))
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith("/api/auth/") && r.status() >= 400)
      failures.push(`${path}:${String(r.status())}`)
  })
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === site.origin
      ? route.continue()
      : route.abort()
  )
  const registration = await page.request.post(
    `${site.origin}/api/auth/sign-up/email`,
    { headers: { Origin: site.origin }, data: fixture }
  )
  expect(registration.status()).toBe(200)
  await page.context().clearCookies()
  await page.goto(`${site.origin}/settings/account`, {
    waitUntil: "networkidle"
  })
  expect(new URL(page.url()).searchParams.get("redirectTo")).toBe(
    "/settings/account"
  )
  await page.getByRole("textbox").first().fill(fixture.email)
  await page.locator('input[type="password"]').first().fill(fixture.password)
  await page.locator('input[type="password"]').first().press("Enter")
  await page.waitForURL(`${site.origin}/settings/account`)
  const settings = page.getByRole("navigation", { name: "Settings" })
  await settings.waitFor()
  await page.reload({ waitUntil: "networkidle" })
  await settings.getByRole("link", { name: "Security", exact: true }).click()
  await page
    .getByRole("heading", { name: "Active sessions", exact: true })
    .waitFor()
  await settings
    .getByRole("link", { name: "Organizations", exact: true })
    .click()
  await page.getByRole("heading", { name: "No organizations" }).waitFor()
  await page
    .getByRole("heading", { name: "Verify your email to view invitations" })
    .waitFor()
  expect(failures).toStrictEqual([])
}, 30_000)
