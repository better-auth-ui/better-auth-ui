import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

async function startDevelopment() {
  const server = await createServer({
    mode: "development",
    server: { host: "127.0.0.1", port: 0, strictPort: true, hmr: false }
  })
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string")
      throw new Error("Missing development listener")
    return {
      origin: `http://127.0.0.1:${globalThis.String(address.port)}`,
      close: () => server.close()
    }
  } catch (error) {
    await server.close()
    throw error
  }
}

it.each([
  ["development", startDevelopment],
  ["production", () => startExample({ port: 0, database: "fixture" })]
] as const)(
  "styles the %s shell on reload without the app script",
  async (_, start) => {
    const example = await start()
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({
          colorScheme: "dark",
          viewport: { width: 640, height: 1024 }
        })
        await page.route("**/*", (route) =>
          route.request().resourceType() === "script"
            ? route.abort()
            : route.continue()
        )
        expect(
          (await page.goto(`${example.origin}/auth/sign-up`))?.status()
        ).toBe(200)
        expect((await page.reload())?.status()).toBe(200)
        const header = page.getByRole("banner")
        const logo = header
          .getByRole("link", { name: "Home", exact: true })
          .locator("svg")
        expect(await page.getByRole("form").count()).toBe(0)
        expect(await logo.boundingBox()).toMatchObject({
          width: 20,
          height: 20
        })
        expect((await header.boundingBox())?.height).toBe(75)
        expect(
          await header.evaluate(
            (element) => getComputedStyle(element).backgroundColor
          )
        ).not.toBe("rgba(0, 0, 0, 0)")
      } finally {
        await browser.close()
      }
    } finally {
      await example.close()
    }
  }
)
