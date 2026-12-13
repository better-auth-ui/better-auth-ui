import { fileURLToPath } from "node:url"
import { chromium, type Page } from "playwright"
import { build } from "vite"
import { beforeAll, expect, it } from "vitest"
import { startExampleSite } from "../server/run"

let site: Awaited<ReturnType<typeof startExampleSite>>
let browser: Awaited<ReturnType<typeof chromium.launch>>
beforeAll(async () => {
  site = await startExampleSite({
    port: 0,
    dev: false,
    inspect: false,
    database: "fixture"
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    browser = await chromium.launch(executablePath ? { executablePath } : {})
  } catch (error) {
    await site.close()
    throw error
  }
  return async () => {
    try {
      await browser.close()
    } finally {
      await site.close()
    }
  }
})

async function withPage(run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ serviceWorkers: "block" })
  try {
    const unexpected: string[] = []
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (
        url.origin === site.origin &&
        !/google|one-tap|one_tap/iu.test(url.pathname)
      )
        return route.continue()
      unexpected.push(url.origin + url.pathname)
      return route.abort()
    })
    await context.routeWebSocket("**/*", (socket) => {
      unexpected.push("websocket")
      return socket.close()
    })
    const page = await context.newPage()
    page.on("pageerror", (error) => unexpected.push(error.message))
    await run(page)
    const session = await context.request.get(
      `${site.origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`,
      { maxRedirects: 0 }
    )
    expect(session.status()).toBe(200)
    expect(await session.json()).toBeNull()
    expect(unexpected).toStrictEqual([])
  } finally {
    await context.close()
  }
}

async function exercise(page: Page, path: string, name: string) {
  const url = site.origin + path
  expect((await page.goto(url))?.status()).toBe(200)
  const password = page.getByLabel("Password", { exact: true })
  await password.fill("fixture-only-password")
  await page.getByRole("button", { name: "Show password", exact: true }).click()
  expect(await password.getAttribute("type")).toBe("text")
  expect(
    await page.getByRole("button", { name, exact: true }).isEnabled()
  ).toBe(true)
  expect(await page.getByText(/google|one tap/iu).count()).toBe(0)
  expect(await page.locator('iframe,script[src*="google" i]').count()).toBe(0)
  expect(page.url()).toBe(url)
}

it(
  "keeps both normal launcher forms interactive without a Google prompt",
  () =>
    withPage(async (page) => {
      await exercise(page, "/auth/sign-in", "Sign In")
      await exercise(page, "/auth/sign-up", "Sign Up")
      expect(await page.getByRole("alert").count()).toBe(0)
    }),
  30_000
)

async function fixtureScript() {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/one-tap/client.ts", import.meta.url)
        ),
        formats: ["es"]
      }
    }
  })
  const bundle = globalThis.Array.isArray(result) ? result[0] : undefined
  if (!bundle || !("output" in bundle) || bundle.output.length !== 1)
    throw new Error("Expected a standalone fixture bundle")
  return bundle.output[0].code
}

it("prompts once per eligible mount, stays anonymous on dismissal and disposes the prompt", async () => {
  const script = await fixtureScript()
  await withPage(async (page) => {
    // Only this browser gets the configured mount; the launcher has no fixture endpoint.
    await page.route(`${site.origin}/fixture.js`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: script })
    )
    await page.route(`${site.origin}/auth/sign-*`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><main></main><output></output><button id="dispose">Dispose</button><script type="module" src="/fixture.js"></script>'
      })
    )
    for (const [path, name, prompt] of [
      ["/auth/sign-in", "Sign In", "signin;"],
      ["/auth/sign-up", "Sign Up", ""],
      ["/auth/sign-up?both", "Sign Up", "signup;"]
    ] as const) {
      await exercise(page, path, name)
      expect(await page.locator("output").textContent()).toBe(prompt)
      await page.getByRole("button", { name: "Dispose" }).click()
      await expect
        .poll(() => page.locator("output").textContent())
        .toBe(prompt ? `${prompt}disposed;closed;` : "closed;")
    }
  })
}, 30_000)
