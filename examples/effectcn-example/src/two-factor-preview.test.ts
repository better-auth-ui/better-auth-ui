import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

// Exercise the native dialog and challenge input, not simulated inspector events.
test("explores both previews without sending credentials or confirming a change", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-preview-"))
  try {
    const server = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      configFile: false,
      envDir: false,
      cacheDir,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }
    })
    try {
      await server.listen()
      const address = server.httpServer?.address()
      if (!address || typeof address === "string") throw new Error("No port")
      const origin = `http://127.0.0.1:${address.port}`
      const executablePath =
        process.env["CHROMIUM_PATH"] ??
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(5000)
        const unexpected: string[] = []
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url())
          if (url.href === `${origin}/preview`) {
            await route.fulfill({
              contentType: "text/html",
              body: "<main></main>"
            })
          } else if (
            url.origin !== origin ||
            url.pathname.startsWith("/api/") ||
            route.request().method() !== "GET"
          ) {
            unexpected.push(url.pathname)
            await route.abort()
          } else {
            await route.continue()
          }
        })
        await page.goto(`${origin}/preview`)
        await page.evaluate(`import('/src/stories/two-factor/previews.ts').then(({ renderSettingsPreview, renderChallengePreview }) => {
          document.body.append(renderSettingsPreview(), renderChallengePreview())
        })`)
        const enable = page
          .getByRole("button", {
            name: "Enable two-factor",
            exact: true
          })
          .first()
        await enable.click()
        const dialog = page.getByRole("dialog")
        await dialog
          .getByLabel("Enter your password to continue", { exact: true })
          .fill("storybook-only")
        await dialog
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .click()
        await dialog.getByRole("alert").waitFor()
        expect(
          await dialog
            .getByLabel("Enter your password to continue", { exact: true })
            .inputValue()
        ).toBe("")
        await dialog.getByRole("button", { name: "Cancel" }).click()
        await page
          .getByText("Two-factor authentication is off", { exact: true })
          .waitFor()
        await page.getByRole("button", { name: /use.*backup code/iu }).click()
        await page
          .getByLabel("Backup code", { exact: true })
          .fill("storybook-only")
        await page.getByRole("button", { name: "Verify", exact: true }).click()
        await page.getByText("Unable to verify the code. Try again.").waitFor()
        await page.getByRole("button", { name: /use.*email/iu }).click()
        await page.getByRole("button", { name: "Email me a code" }).click()
        await page
          .getByText("Could not send an email code. Try again.")
          .waitFor()
        expect(unexpected).toStrictEqual([])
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
