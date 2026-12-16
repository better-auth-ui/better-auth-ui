import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

test("submits the three installed forms without sending sample details to an endpoint", async () => {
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
        await page.evaluate(`import('/src/stories/username/previews.ts').then(({ renderSignIn, renderSignUp, renderUserProfile }) => {
          document.body.append(renderSignIn(), renderSignUp(), renderUserProfile())
        })`)
        const signIn = page.getByRole("form", { name: "Sign In", exact: true })
        for (const label of ["Forgot password?", "Sign Up", "Sign In"]) {
          expect(
            await page.getByRole("link", { name: label, exact: true }).count()
          ).toBe(1)
        }
        expect(
          await page
            .getByText(/Try a sample username|Use sample details/u)
            .count()
        ).toBe(0)
        await signIn.locator('[name="identifier"]').fill("sample.user")
        await signIn.locator('[name="password"]').fill("sample-password")
        await signIn
          .getByRole("button", { name: "Sign In", exact: true })
          .click()
        await page
          .getByText(
            "Preview received username sign-in. No session was created."
          )
          .waitFor()

        const signUp = page.getByRole("form", { name: "Sign Up", exact: true })
        await signUp.locator('[name="name"]').fill("Sample Person")
        await signUp.locator('[name="email"]').fill("sample@example.test")
        const handle = signUp.locator('[name="username"]')
        await handle.fill("grace")
        await signUp
          .getByText("Username is already taken. Please try another.")
          .waitFor()
        await handle.fill("sample.user")
        await signUp.getByText("Username is available").waitFor()
        await signUp.locator('[name="password"]').fill("sample-password")
        await signUp
          .getByRole("button", { name: "Sign Up", exact: true })
          .click()
        await page
          .getByText(
            "Preview accepted the sample registration. No account was created."
          )
          .waitFor()

        const profile = page.getByRole("form", { name: "User profile" })
        const profileHandle = profile.locator('[name="username"]')
        expect(await profileHandle.inputValue()).toBe("ada")
        await profileHandle.fill("sample.profile")
        await profile.getByText("Username is available").waitFor()
        await profile.locator('button[type="submit"]').click()
        await page.getByText("Profile updated.", { exact: true }).waitFor()
        expect(await profileHandle.inputValue()).toBe("sample.profile")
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
