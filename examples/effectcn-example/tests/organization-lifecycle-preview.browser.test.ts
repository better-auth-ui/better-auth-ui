import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type Locator, type Page } from "playwright"
import { createServer } from "vite"
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest"

const stories = [
  {
    story: "LeaveOrganizationDialog",
    title: "Leave organization",
    success: "You left the organization"
  },
  {
    story: "DeleteOrganizationDialog",
    title: "Delete organization",
    success: "Organization deleted successfully"
  }
] as const

const zone = "OrganizationDangerZone"
let origin: string
let browser: Browser | undefined
let cleanUp: (() => Promise<void>) | undefined

beforeAll(async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-lifecycle-preview-"))
  try {
    const server = await createServer({
      envDir: false,
      cacheDir,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }
    })
    cleanUp = async () => {
      try {
        await server.close()
      } finally {
        await rm(cacheDir, { recursive: true, force: true })
      }
    }
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string")
      throw new Error("Expected a local preview server")
    origin = `http://127.0.0.1:${address.port}`
    const executablePath = process.env["CHROMIUM_PATH"]
    browser = await chromium.launch(executablePath ? { executablePath } : {})
  } catch (error) {
    if (!cleanUp) await rm(cacheDir, { recursive: true, force: true })
    throw error
  }
})

afterAll(async () => {
  try {
    await browser?.close()
  } finally {
    await cleanUp?.()
  }
})

async function openPreview(
  story: (typeof stories)[number]["story"] | typeof zone
) {
  if (!browser) throw new Error("Expected a Chromium browser")
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    serviceWorkers: "block"
  })
  const requests: string[] = []
  const errors: string[] = []
  onTestFinished(async () => {
    await page.close()
    expect(requests).toStrictEqual([])
    expect(errors).toStrictEqual([])
  })
  page.on("pageerror", (error) => errors.push(error.message))
  const url = `${origin}/lifecycle-preview-test.html`
  await page.route("**/*", (route) => {
    const request = route.request()
    if (request.url() === url && request.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html data-mode="light"><meta name="viewport" content="width=device-width, initial-scale=1"><body><script type="module">
          import { ${story} as preview } from "/src/organizations.stories.ts";
          document.body.append(preview.render());
        </script></body></html>`
      })
    if (
      new URL(request.url()).origin === origin &&
      request.method() === "GET" &&
      ["script", "stylesheet", "font", "image"].includes(request.resourceType())
    )
      return route.continue()
    requests.push(`${request.method()} ${request.url()}`)
    return route.abort()
  })
  await page.goto(url)
  return page
}

const hasFocus = (element: Locator) =>
  element.evaluate((node) => node === document.activeElement)

const named = (name: string) => ({ name, exact: true })

async function expectModal(page: Page, title: string) {
  // The native dialog state distinguishes a hidden element from a true modal.
  await expect.poll(() => page.locator("dialog:modal").count()).toBe(1)
  const dialog = page.getByRole("alertdialog", named(title))
  expect(await dialog.isVisible()).toBe(true)
  expect(await dialog.getByRole("heading", named(title)).isVisible()).toBe(true)
  expect(
    await dialog.getByText("Design Studio", { exact: true }).isVisible()
  ).toBe(true)
  expect(
    await dialog.getByText("design-studio", { exact: true }).isVisible()
  ).toBe(true)
  return dialog
}

it.each(stories)(
  "opens $story from the keyboard, cancels, and simulates completion",
  async ({ story, title, success }) => {
    const page = await openPreview(story)
    const trigger = page.getByRole("main").getByRole("button", named(title))
    const status = page.getByRole("status")
    await trigger.waitFor()
    expect(await page.locator("dialog:modal").count()).toBe(0)
    await page.keyboard.press("Tab")
    expect(await hasFocus(trigger)).toBe(true)
    await page.keyboard.press("Enter")
    const dialog = await expectModal(page, title)
    expect(
      await page.locator("main button[aria-haspopup=dialog]").count()
    ).toBe(1)
    const opener = page.locator("main button[aria-haspopup=dialog]")
    const cancel = dialog.getByRole("button", named("Cancel"))
    const confirm = dialog.getByRole("button", named(title))
    for (const dismiss of [
      () => page.keyboard.press("Escape"),
      () => cancel.click()
    ]) {
      await expect.poll(() => hasFocus(cancel)).toBe(true)
      await dismiss()
      await page.locator("dialog").waitFor({ state: "detached" })
      await expect.poll(() => hasFocus(opener)).toBe(true)
      expect(await status.count()).toBe(0)
      await page.keyboard.press("Enter")
      await expectModal(page, title)
    }

    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now() + 100))
    await page.keyboard.press("Tab")
    expect(await hasFocus(confirm)).toBe(true)
    await page.keyboard.press("Enter")
    await dialog.locator('form[aria-busy="true"]').waitFor()
    expect(await confirm.isDisabled()).toBe(true)
    expect(await cancel.isDisabled()).toBe(true)
    expect(await status.count()).toBe(0)
    await page.keyboard.press("Escape")
    expect(await dialog.isVisible()).toBe(true)
    await page.clock.runFor(5000)
    await page.locator("dialog").waitFor({ state: "detached" })
    await status.waitFor()
    expect(await status.textContent()).toBe(success)
    await expect.poll(() => hasFocus(opener)).toBe(true)
  },
  25_000
)

it("preserves the danger-zone preview and its two working row triggers", async () => {
  const page = await openPreview(zone)
  await page.getByRole("heading", named("Danger zone")).waitFor()
  for (const { title } of stories) {
    const trigger = page.getByRole("button", named(title))
    await trigger.press("Enter")
    await expectModal(page, title)
    await page.keyboard.press("Escape")
    await page.locator("dialog").waitFor({ state: "detached" })
    await expect.poll(() => hasFocus(trigger)).toBe(true)
  }
  expect(await page.getByRole("status").count()).toBe(0)
}, 25_000)
