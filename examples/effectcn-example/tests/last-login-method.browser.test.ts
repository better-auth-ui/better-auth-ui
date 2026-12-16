import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each([
  { method: "email", identity: fixture.email, consent: true },
  { method: "username", identity: "fixture.account", consent: true },
  { method: "email", identity: fixture.email, consent: false },
  { method: "email", identity: fixture.email, consent: undefined }
])(
  "persists $method across sign-out only with consent: $consent",
  async ({ method, identity, consent }) => {
    const viteCacheDir = await mkdtemp(join(tmpdir(), "last-login-method-"))
    try {
      const site = await startExampleSite({
        port: await availablePort(),
        dev: true,
        inspect: false,
        database: "fixture",
        viteCacheDir,
        ...(consent !== undefined && { lastLoginMethodConsent: consent })
      })
      try {
        const browser = await chromium.launch({
          executablePath: "/usr/bin/chromium"
        })
        try {
          const page = await browser.newPage({ baseURL: site.origin })
          page.setDefaultTimeout(9000)
          const badge = page.locator('[data-slot="last-used-badge"]')
          const cookie = "better-auth-effect-example.last_used_login_method"
          await page.goto("/auth/sign-in")
          const form = page.getByRole("form", { name: "Sign In" })
          await form.getByLabel("Username", { exact: true }).fill(identity)
          expect(await badge.count()).toBe(0)
          await form
            .getByLabel("Password", { exact: true })
            .fill(fixture.password)
          await form
            .getByRole("button", { name: "Sign In", exact: true })
            .click()
          await page.waitForURL(`${site.origin}/settings/account`)
          const stored = (await page.context().cookies()).find(
            (item) => item.name === cookie
          )
          expect(stored?.value).toBe(consent ? method : undefined)
          expect(
            (
              await page.request.post("/api/auth/sign-out", {
                headers: { Origin: site.origin },
                data: {}
              })
            ).ok()
          ).toBe(true)
          await page.goto("/auth/sign-up")
          await page.getByRole("form", { name: "Sign Up" }).waitFor()
          expect(await badge.count()).toBe(0)
          await page.getByRole("link", { name: "Sign In", exact: true }).click()
          await form.waitFor()
          if (consent) await badge.waitFor()
          expect(await badge.count()).toBe(consent ? 1 : 0)
          expect(
            await form
              .locator(
                'input[name="identifier"] + [data-slot="last-used-badge"]'
              )
              .allTextContents()
          ).toStrictEqual(consent ? ["Last"] : [])
          await page
            .context()
            .addCookies([{ name: cookie, value: "github", url: site.origin }])
          await page.goto("/auth/sign-in?view=document", {
            waitUntil: "networkidle"
          })
          await form.waitFor()
          expect(
            await page.locator('meta[name="fixture-last-login-method"]').count()
          ).toBe(consent === undefined ? 0 : 1)
          if (consent !== undefined) await badge.waitFor()
          expect(await badge.count()).toBe(consent === undefined ? 0 : 1)
          if (consent === undefined) return
          expect(
            await page
              .getByRole("button", { name: /GitHub/u })
              .locator('[data-slot="last-used-badge"]')
              .textContent()
          ).toBe("Last")
          expect(await badge.count()).toBe(1)
        } finally {
          await browser.close()
        }
      } finally {
        await site.close()
      }
    } finally {
      await rm(viteCacheDir, { recursive: true, force: true })
    }
  },
  60_000
)
