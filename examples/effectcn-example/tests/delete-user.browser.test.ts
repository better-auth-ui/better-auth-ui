import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { chromium } from "playwright"
import { renderDeleteAccountVerificationEmail } from "../src/components/auth/email/delete-account-verification"
import { expect, test } from "vitest"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

test.each([false, true])(
  "Security deletes a disposable owner only after confirmation (verification: %s)",
  async (verification) => {
    const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-delete-user-"))
    let link = ""
    try {
      const site = await startExampleSite({
        port: await availablePort(),
        dev: true,
        inspect: false,
        database: "fixture",
        webAuthnLocalhost: true,
        viteCacheDir: cacheDir,
        ...(verification && {
          receiveDeleteVerification: (url: string) => {
            link = url
          }
        })
      })
      try {
        const browser = await chromium.launch({
          executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
        })
        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(8000)
          await page.route("**/*", (route) =>
            new URL(route.request().url()).origin === site.origin
              ? route.continue()
              : route.abort()
          )
          const password = randomUUID()
          const signup = await page.request.post(
            `${site.origin}/api/auth/sign-up/email`,
            {
              headers: { Origin: site.origin },
              data: {
                email: `${randomUUID()}@synthetic.invalid`,
                username: `owner.${randomUUID().slice(0, 8)}`,
                name: "Disposable owner",
                password
              }
            }
          )
          expect(signup.ok()).toBe(true)
          await signup.dispose()
          const signedIn = async () => {
            const response = await page.request.get(
              `${site.origin}/api/auth/get-session`
            )
            return response.ok() && Boolean(await response.json())
          }
          await page.goto(`${site.origin}/settings/security`)
          const zone = page.getByRole("region", { name: "Danger zone" })
          await zone.getByRole("button", { name: "Delete account" }).click()
          const dialog = zone.getByRole("alertdialog")
          const input = dialog.locator("input")
          expect(await input.count()).toBe(verification ? 0 : 1)
          if (!verification) {
            await input.evaluate((node, value) => {
              if (node instanceof HTMLInputElement) node.value = value
            }, password)
          }
          await dialog.getByRole("button", { name: "Delete account" }).click()
          const confirmByEmail = async () => {
            await zone
              .getByText("Check your email to confirm account deletion.")
              .waitFor()
            expect(await signedIn()).toBe(true)
            expect(Boolean(link)).toBe(true)
            const cookie = (await page.context().cookies(site.origin))
              .map(({ name, value }) => `${name}=${value}`)
              .join("; ")
            const html = await Effect.runPromise(
              renderDeleteAccountVerificationEmail({ url: link })
            )
            const action = await page.evaluate((source) => {
              const doc = new DOMParser().parseFromString(source, "text/html")
              return doc.querySelector("a")?.getAttribute("href")
            }, html)
            expect(Object.is(action, link)).toBe(true)
            const receipt = await site.confirmDeleteVerification?.(
              cookie,
              action ?? ""
            )
            expect(receipt?.status).toBe(200)
          }
          if (verification) await confirmByEmail()
          else await page.waitForURL(`${site.origin}/auth/sign-in`)
          expect(Boolean(link)).toBe(verification)
          expect(await signedIn()).toBe(false)
        } finally {
          await browser.close()
        }
      } finally {
        await site.close()
      }
    } finally {
      await rm(cacheDir, { recursive: true, force: true })
    }
  },
  30_000
)
