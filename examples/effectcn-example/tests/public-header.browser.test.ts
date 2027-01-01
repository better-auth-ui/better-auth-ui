import { chromium, type Page } from "playwright"
import sharp from "sharp"
import { build } from "vite"
import { expect, it, onTestFinished } from "vitest"

const origin = "http://localhost:4141"
const reference = "http://localhost:3000"
const query = "?redirectTo=%2Fsettings%2Fsecurity"

function assetType(path: string) {
  if (path.endsWith(".css")) return "text/css"
  if (path.endsWith(".js")) return "application/javascript"
  return "font/woff2"
}

async function serveLauncher(page: Page) {
  const result = await build({ build: { write: false }, logLevel: "error" })
  if (Array.isArray(result) || !("output" in result))
    throw new Error("Missing build")
  const assets = new Map(
    result.output.map((item) => [
      `/${item.fileName}`,
      item.type === "chunk" ? item.code : item.source
    ])
  )
  const html = assets.get("/index.html")
  if (typeof html !== "string") throw new TypeError("Missing document")

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || route.request().method() !== "GET")
      return route.abort()
    if (
      url.pathname === "/auth/sign-in" ||
      url.pathname === "/auth/magic-link"
    ) {
      return route.fulfill({
        contentType: "text/html",
        body: html.replace(
          '<main id="app"',
          '<main id="app" data-example-launcher="true" data-github="true"'
        )
      })
    }
    const body = assets.get(url.pathname)
    if (!body) return route.abort()
    return route.fulfill({
      contentType: assetType(url.pathname),
      body: typeof body === "string" ? body : Buffer.from(body)
    })
  })
}

async function pixels(page: Page, selector: string) {
  const region = page.locator(selector).first()
  await region.waitFor()
  await region.evaluate(async (element) => {
    await Promise.all(
      element.getAnimations().map((animation) => animation.finished)
    )
  })
  const box = await region.boundingBox()
  if (!box) throw new Error(`Missing ${selector}`)
  const clip = {
    x: Math.round(box.x),
    y: Math.floor(box.y),
    width: Math.round(box.width),
    height: Math.ceil(box.height)
  }
  const image = await page.screenshot({ animations: "disabled", clip })
  return { box, data: await sharp(image).removeAlpha().raw().toBuffer() }
}

async function capture(
  page: Page,
  {
    width,
    colorScheme,
    path
  }: {
    readonly width: number
    readonly colorScheme: "light" | "dark"
    readonly path: string
  }
) {
  await page.setViewportSize({ width, height: 900 })
  await page.emulateMedia({ colorScheme })
  await page.goto(path, { waitUntil: "networkidle", timeout: 12_000 })
  await page.evaluate(async (dark) => {
    document.documentElement.classList.toggle("dark", dark)
    await document.fonts.ready
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity
        )
        .map((animation) => animation.finished.catch(() => undefined))
    )
  }, colorScheme === "dark")
  await page.mouse.click(1, 110)
  const header = await pixels(page, "header")
  const card = await pixels(page, '[data-slot="card"]')
  await page.locator("header button[aria-label=Account]").click()
  const menu = await pixels(page, "[role=menu]:visible")
  const theme = await pixels(page, "[role=menu]:visible [role=tablist]:visible")
  await page.keyboard.press("Escape")
  await page.locator("[role=menu]").waitFor({ state: "hidden" })
  return { header, card, menu, theme }
}

function differentPixels(a: Buffer, b: Buffer) {
  expect(a).toHaveLength(b.length)
  let count = 0
  for (let i = 0; i < a.length; i += 3) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) count++
  }
  return count
}

async function compareReference(page: Page, ref: Page) {
  await ref.routeWebSocket("**/*", (ws) => ws.close())
  await ref.route("**/*", (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== reference || request.method() !== "GET")
      return route.abort()
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: null })
    return route.continue()
  })
  for (const path of ["/auth/sign-in", "/auth/magic-link"]) {
    for (const width of [320, 390, 1440])
      for (const colorScheme of ["light", "dark"] as const) {
        const expected = await capture(ref, {
          width,
          colorScheme,
          path: reference + path
        })
        const actual = await capture(page, {
          width,
          colorScheme,
          path: origin + path + query
        })
        for (const region of ["header", "card", "menu", "theme"] as const) {
          const target = expected[region]
          const candidate = actual[region]
          const label = `${path} ${width} ${colorScheme} ${region}`
          expect.soft(candidate.box, label).toStrictEqual(target.box)
          const count = differentPixels(target.data, candidate.data)
          process.stdout.write(`${label}: ${count} different pixels\n`)
          expect.soft(count, label).toBe(0)
        }
      }
  }
}

it("keeps guest navigation, theme choices and sign-in destinations available", async () => {
  const browser = await chromium.launch({
    args: ["--disable-partial-raster"],
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: "block" })
  page.setDefaultTimeout(4000)
  await serveLauncher(page)
  await page.goto(`${origin}/auth/sign-in${query}`)
  const account = page.locator("header button[aria-label=Account]")
  await account.waitFor()
  const card = page.locator('[data-slot="card"]')
  expect(await card.locator("button, a").allTextContents()).toStrictEqual([
    "",
    "Sign In",
    "Continue with Magic Link",
    "Continue with Email Code",
    "Continue with Passkey",
    "Continue with GitHub",
    "Forgot password?",
    "Sign Up"
  ])
  expect
    .soft(await page.getByRole("link", { name: "Verify Email" }).count())
    .toBe(0)
  for (const path of ["magic-link", "email-otp"]) {
    expect(
      await card.locator(`a[href^="/auth/${path}"]`).getAttribute("href")
    ).toBe(`/auth/${path}${query}`)
  }
  if (process.env["PUBLIC_FORMS_REFERENCE"] === reference) {
    await compareReference(
      page,
      await browser.newPage({ serviceWorkers: "block" })
    )
  }
  await account.click()
  const menu = page.getByRole("menu")
  await menu.waitFor()
  expect(
    await menu.locator("[role=menuitem]:visible").allTextContents()
  ).toStrictEqual(["Sign In", "Sign Up", "Theme"])
  for (const path of ["sign-in", "sign-up"]) {
    expect(
      await menu.locator(`[data-menu-item="${path}"]`).getAttribute("href")
    ).toBe(`/auth/${path}${query}`)
  }
  await menu.locator("[role=tab][aria-label=Light]:visible").click()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset["mode"]))
    .toBe("light")
  await page.keyboard.press("Escape")
  await page.reload()
  await account.click()
  expect(
    await menu.getByRole("tab", { selected: true }).getAttribute("aria-label")
  ).toBe("Light")
}, 60_000)
