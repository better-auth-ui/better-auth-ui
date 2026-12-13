import { execFileSync } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { chromium, type Page } from "playwright"
import { expect, test } from "vitest"

const reference =
  "http://127.0.0.1:3320/storybook/shadcn/iframe?id=shadcn-ui-plugins-complete-coverage--admin-preview&viewMode=story"
const preview = "http://preview.local"
async function measure(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  const grace = page.getByRole("button", { name: "Grace Hopper", exact: true })
  await grace.waitFor()
  const headers = await page.getByRole("columnheader").allTextContents()
  const row = page.getByRole("row").filter({ has: grace })
  expect(await row.getByText("GR", { exact: true }).count()).toBe(1)
  expect(
    await page.getByRole("button", { name: "Search", exact: true }).count()
  ).toBe(0)
  const nav = page.getByRole("link", { name: "Users", exact: true })
  expect(await nav.getAttribute("aria-current")).toBe("page")
  expect(await nav.locator("svg").count()).toBe(1)
  expect(
    await page
      .getByRole("button", { name: "Create user", exact: true })
      .locator("svg")
      .count()
  ).toBe(1)
  const filters = await page.getByRole("combobox").all()
  const search = page.getByRole("textbox", { name: "Search by email" })
  const positions = await Promise.all(
    [...filters, search].map((locator) => locator.boundingBox())
  )
  expect(positions).toHaveLength(4)
  const filterRows = new Set(
    positions.map((p) => p && Math.round((p.y + p.height / 2) / 8))
  )
  expect(filterRows.size).toBe(width === 390 ? 4 : width === 900 ? 2 : 1)
  const next = page.getByRole("button", { name: "Next page" })
  expect(await next.locator("svg").count()).toBe(1)
  const range = await page.getByText("1-3 of 3", { exact: true }).boundingBox()
  const pager = await next.boundingBox()
  expect(pager && range && pager.x > range.x + range.width).toBe(true)
  await row.getByText("Active", { exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("tab", { name: "Overview" }).waitFor()
  await dialog.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished))
  })
  const overview = await dialog.boundingBox()
  if (!overview) throw new Error("Missing inspector")
  await dialog.getByRole("switch", { name: "Email verified" }).waitFor()
  expect(await dialog.getByText("GR", { exact: true }).count()).toBe(1)
  expect(
    await dialog.getByText("grace@example.com", { exact: true }).count()
  ).toBe(1)
  expect(
    await dialog.getByRole("menuitem", { name: "Impersonate user" }).count()
  ).toBe(0)
  const name = await dialog
    .getByRole("textbox", { name: "Name", exact: true })
    .boundingBox()
  const email = await dialog
    .getByRole("textbox", { name: "Email", exact: true })
    .boundingBox()
  expect(name && email && Math.abs(name.y - email.y) < 3).toBe(width >= 768)
  const close = dialog.getByRole("button", { name: "Close", exact: true })
  const closeBox = await close.boundingBox()
  expect(
    closeBox &&
      closeBox.x > overview.x + overview.width - 64 &&
      closeBox.y < overview.y + 32
  ).toBe(true)
  const save = dialog.getByRole("button", { name: "Save changes", exact: true })
  expect(
    await save.evaluate(
      (el) =>
        el instanceof HTMLButtonElement &&
        !!el.form?.querySelector('input[type="email"]')
    )
  ).toBe(true)
  const saveBox = await save.boundingBox()
  const scroll = dialog.getByText("Danger zone", { exact: true })
  await scroll.scrollIntoViewIfNeeded()
  expect(await save.boundingBox()).toStrictEqual(saveBox)
  expect(await close.boundingBox()).toStrictEqual(closeBox)
  expect(await save.isVisible()).toBe(true)
  expect(
    await dialog
      .getByRole("button", { name: "Cancel", exact: true })
      .isVisible()
  ).toBe(true)
  await dialog.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Impersonate user" }).waitFor()
  await page.keyboard.press("Escape")
  await dialog.getByRole("tab", { name: "Sessions" }).click()
  await dialog.getByRole("tabpanel").getByText("No active sessions").waitFor()
  expect(
    await dialog
      .getByText("No active sessions", { exact: true })
      .evaluate((el) => getComputedStyle(el).textAlign)
  ).toBe("center")
  expect(
    await dialog
      .getByRole("tab", { name: "Sessions" })
      .getAttribute("aria-selected")
  ).toBe("true")
  expect(await close.boundingBox()).toStrictEqual(closeBox)
  const sessions = await dialog.boundingBox()
  expect(sessions).toStrictEqual(overview)
  await dialog.getByRole("button", { name: "Close", exact: true }).click()
  return {
    width: overview.width,
    height: overview.height,
    headers: headers.map((s) => s.trim().replace(/\s*[↑↓]$/u, ""))
  }
}

async function checkReferenceLayout(page: Page) {
  for (const [width, height, columns, dialogWidth] of [
    [390, 900, ["Name", "Status"], 358],
    [900, 900, ["Name", "Role", "Status"], 896],
    [1280, 900, ["Name", "Role", "Status", "Created"], 896],
    [1280, 720, ["Name", "Role", "Status", "Created"], 896]
  ] as const) {
    expect(await measure(page, width, height)).toStrictEqual({
      headers: columns,
      width: dialogWidth,
      height: Math.min(832, height - 32)
    })
  }
}

test("served shadcn Admin has the same controls, breakpoints and dimensions", async (context) => {
  const available = await fetch(reference, {
    signal: AbortSignal.timeout(2000)
  }).then(
    (r) => r.ok,
    () => false
  )
  context.skip(!available, "Local shadcn Storybook on :3320 is unavailable")
  expect.hasAssertions()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(6000)
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith("http://127.0.0.1:3320/storybook/shadcn/") &&
      route.request().method() === "GET"
        ? route.continue()
        : route.abort()
    )
    await page.goto(reference)
    await checkReferenceLayout(page)
  } finally {
    await browser.close()
  }
}, 30_000)

test("built Admin preserves responsive columns and inspector geometry across tabs", async () => {
  expect.hasAssertions()
  const directory = await mkdtemp(join(tmpdir(), "admin-preview-"))
  try {
    execFileSync(
      "bun",
      [
        "--no-env-file",
        "x",
        "--no-install",
        "storybook",
        "build",
        "--output-dir",
        directory
      ],
      { stdio: "pipe" }
    )
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(6000)
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url())
        if (route.request().method() === "GET" && url.origin === preview) {
          const file = join(directory, url.pathname)
          if (file.startsWith(`${directory}/`) && existsSync(file))
            return route.fulfill({ path: file })
        }
        return route.abort()
      })
      await page.goto(
        `${preview}/iframe.html?id=effect-ui-admin--admin-preview&viewMode=story`
      )
      await checkReferenceLayout(page)
    } finally {
      await browser.close()
    }
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
}, 120_000)
