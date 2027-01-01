import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

const endpoint = "/api/auth/security-settings/two-factor"
const entry = "/two-factor-fixture.ts"

test("keeps setup and backup codes in the open dialog and clears them on close", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-two-factor-"))
  try {
    const server = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      configFile: false,
      envDir: false,
      cacheDir,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      plugins: [
        {
          name: "isolated-two-factor-settings",
          resolveId: (id) => (id === entry ? `\0${entry}` : undefined),
          load: (id) =>
            id === `\0${entry}`
              ? `
          import { Effect, Layer } from "effect";
          import { BrowserHost } from "effect/ui/html";
          import { TwoFactorSettings } from "/src/components/auth/security-two-factor/two-factor-settings.ts";
          BrowserHost.mount(TwoFactorSettings, { ...(location.hash === "#configured" && { enrollmentMethods: ["totp", "otp"], allowPasswordless: true }), localization: { twoFactor: "Account protection", verify: "Confirm setup" } }, document.querySelector("main"), {
            head: false
          }).pipe(Layer.launch, Effect.runFork);
        `
              : undefined,
          configureServer: ({ middlewares }) => {
            middlewares.use((req, res, next) => {
              if (req.url !== "/") {
                next()
                return
              }
              res.setHeader("Content-Type", "text/html")
              res.end(
                `<main></main><script type="module" src="${entry}"></script>`
              )
            })
          }
        }
      ]
    })
    try {
      await server.listen()
      const address = server.httpServer?.address()
      if (typeof address !== "object" || !address)
        throw new Error("Local browser server did not bind")
      const origin = `http://127.0.0.1:${address.port}`
      const executablePath =
        process.env["CHROMIUM_PATH"] ??
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        let enabled = false
        let enrollmentRequests = 0
        let wrongPassword = true
        let capabilities: {
          passwordRequired?: boolean
          deliveredCodeEnrollment?: boolean
        } = {}
        let deliveredBody: unknown
        let managementBody: unknown
        const codes = Array.from(
          { length: 10 },
          (_, i) => `testx-${String(i).padStart(5, "0")}`
        )
        const rotation = codes.map((code) => code.replace("testx", "testy"))
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) {
            await route.abort()
            return
          }
          switch (url.pathname) {
            case `${endpoint}/status`: {
              await route.fulfill({ json: { enabled, ...capabilities } })
              return
            }
            case `${endpoint}/enable`: {
              enrollmentRequests += 1
              const body: unknown = route.request().postDataJSON()
              if (
                body &&
                typeof body === "object" &&
                "method" in body &&
                body.method === "otp"
              ) {
                deliveredBody = body
                enabled = true
                await route.fulfill({ json: { enabled } })
                return
              }
              if (wrongPassword) {
                await route.fulfill({
                  status: 400,
                  json: { code: "BAD_REQUEST" }
                })
                return
              }
              await route.fulfill({
                json: {
                  setupId: "local-setup",
                  totpURI: "otpauth://totp/Test?secret=AAAAAAAA",
                  backupCodes: codes
                }
              })
              return
            }
            case `${endpoint}/verify-totp`: {
              enabled = true
              await route.fulfill({ json: { enabled } })
              return
            }
            case `${endpoint}/generate-backup-codes`: {
              managementBody = route.request().postDataJSON()
              await route.fulfill({ json: { backupCodes: rotation } })
              return
            }
            case `${endpoint}/disable`: {
              managementBody = route.request().postDataJSON()
              enabled = false
              await route.fulfill({ json: { enabled } })
              return
            }
            default: {
              await route.continue()
            }
          }
        })
        await page.goto(origin)
        const card = page.getByRole("region", {
          name: "Account protection",
          exact: true
        })
        const enable = card
          .getByRole("button", {
            name: "Enable two-factor",
            exact: true
          })
          .first()
        const dialog = card.getByRole("dialog")
        const password = dialog.getByLabel("Enter your password to continue", {
          exact: true
        })
        const syntheticPassword = "throwaway form input"
        await enable.waitFor({ timeout: 5000 })
        await enable.click()
        await password.fill(syntheticPassword)
        await page.keyboard.press("Escape")
        await dialog.waitFor({ state: "hidden" })
        expect(enrollmentRequests).toBe(0)
        await enable.click()
        expect(Object.is(await password.inputValue(), "")).toBe(true)
        await password.fill(syntheticPassword)
        await dialog
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .click()
        await dialog.getByRole("alert").waitFor()
        expect(Object.is(await password.inputValue(), "")).toBe(true)
        wrongPassword = false
        await password.fill(syntheticPassword)
        await dialog
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .click()
        await dialog
          .getByLabel("Can't scan? Enter this setup key instead", {
            exact: true
          })
          .waitFor()
        expect(await dialog.locator("canvas").count()).toBe(1)
        expect(
          await dialog
            .getByRole("heading", { name: "Backup codes", exact: true })
            .count()
        ).toBe(0)
        await dialog.getByLabel("Authenticator code").fill("123456")
        await dialog
          .getByRole("button", { name: "Confirm setup", exact: true })
          .click()
        await dialog
          .getByRole("heading", { name: "Backup codes", exact: true })
          .waitFor()
        expect(await dialog.getByRole("listitem").count()).toBe(10)
        expect(
          await dialog
            .getByLabel("Can't scan? Enter this setup key instead", {
              exact: true
            })
            .count()
        ).toBe(0)
        expect(await dialog.locator("canvas").count()).toBe(0)
        await dialog.getByRole("button", { name: "Done" }).click()
        await page.locator("dialog").waitFor({ state: "detached" })
        await card
          .getByRole("button", { name: "Regenerate backup codes" })
          .click()
        await password.fill(syntheticPassword)
        await dialog
          .getByRole("button", { name: "Regenerate backup codes" })
          .click()
        await dialog
          .getByRole("heading", { name: "Backup codes", exact: true })
          .waitFor()
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          dialog
            .getByRole("button", { name: "Download .txt", exact: true })
            .click()
        ])
        expect(download.suggestedFilename()).toBe("backup-codes.txt")
        await page.keyboard.press("Escape")
        await dialog.waitFor({ state: "hidden" })
        await card
          .getByRole("button", { name: "Disable two-factor", exact: true })
          .click()
        await password.fill(syntheticPassword)
        await dialog
          .getByRole("button", { name: "Disable two-factor", exact: true })
          .click()
        await dialog.waitFor({ state: "hidden" })
        await enable.waitFor()
        expect(new URL(page.url()).search).toBe("")
        const methods = dialog.getByRole("combobox", {
          name: "Choose how you want to verify future sign-ins"
        })
        capabilities = {
          passwordRequired: false,
          deliveredCodeEnrollment: true
        }
        await page.reload()
        await enable.click()
        await password.waitFor()
        expect(await methods.count()).toBe(0)
        await page.goto(`${origin}/#configured`)
        capabilities = {}
        await page.reload()
        await enable.click()
        await password.waitFor()
        expect(await methods.count()).toBe(0)
        capabilities = { passwordRequired: true, deliveredCodeEnrollment: true }
        await page.reload()
        await enable.click()
        await password.waitFor()
        await methods.waitFor({ timeout: 3000 })
        capabilities.passwordRequired = false
        await page.reload()
        await enable.click()
        await methods.selectOption({ label: "Email or SMS code" })
        expect(await password.count()).toBe(0)
        await dialog
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .click()
        await card
          .getByText("Two-factor authentication is on", { exact: true })
          .waitFor()
        expect(await dialog.count()).toBe(0)
        expect(deliveredBody).toStrictEqual({ method: "otp" })
        await card
          .getByRole("button", { name: "Regenerate backup codes" })
          .click()
        expect(await password.count()).toBe(0)
        await dialog
          .getByRole("button", { name: "Regenerate backup codes" })
          .click()
        await dialog.getByRole("button", { name: "Done" }).click()
        expect(managementBody).toStrictEqual({})
        managementBody = undefined
        await card.getByRole("button", { name: "Disable two-factor" }).click()
        expect(await password.count()).toBe(0)
        await dialog.getByRole("button", { name: "Disable two-factor" }).click()
        await card
          .getByText("Two-factor authentication is off", { exact: true })
          .waitFor()
        expect(managementBody).toStrictEqual({})
      } finally {
        await browser.close()
      }
    } finally {
      await server.close()
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}, 30_000)
