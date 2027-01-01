import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

test("cycles focus inside the wallet confirmation and restores its row trigger", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-wallet-"))
  try {
    const server = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      configFile: false,
      plugins: [tailwindcss()],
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
        await page.evaluate(`import('/src/siwe.stories.ts').then(({ WalletAccountsPreview }) => {
          document.body.append(WalletAccountsPreview.render({}))
        })`)
        await page.getByRole("button", { name: "Connect wallet" }).click()
        const trigger = page
          .getByRole("button", { name: "Remove wallet", exact: true })
          .nth(1)
        expect(
          await trigger
            .locator("svg")
            .evaluate((node) => node.getBoundingClientRect().width)
        ).toBe(16)
        await trigger.focus()
        await page.keyboard.press("Enter")
        const dialog = page.getByRole("alertdialog")
        const cancel = dialog.getByRole("button", { name: "Cancel" })
        const confirm = dialog.getByRole("button", { name: "Remove wallet" })
        const focused = (element: typeof trigger) =>
          element.evaluate((node) => node === document.activeElement)
        await dialog.waitFor()
        expect(await focused(cancel)).toBe(true)
        await page.keyboard.press("Tab")
        expect(await focused(confirm)).toBe(true)
        await page.keyboard.press("Tab")
        expect(await focused(cancel)).toBe(true)
        expect(
          await cancel.evaluate((node) => getComputedStyle(node).boxShadow)
        ).toMatch(/0px 0px 0px 3px/u)
        await page.keyboard.press("Shift+Tab")
        expect(await focused(confirm)).toBe(true)
        await page.keyboard.press("Shift+Tab")
        expect(await focused(cancel)).toBe(true)
        await page.keyboard.press("Escape")
        await dialog.waitFor({ state: "detached" })
        expect(await focused(trigger)).toBe(true)
        await page.keyboard.press("Enter")
        await dialog.waitFor()
        expect(await focused(cancel)).toBe(true)
        await page.keyboard.press("Enter")
        await dialog.waitFor({ state: "detached" })
        expect(await focused(trigger)).toBe(true)
        expect(
          await page
            .getByRole("button", { name: "Remove wallet", exact: true })
            .count()
        ).toBe(2)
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
