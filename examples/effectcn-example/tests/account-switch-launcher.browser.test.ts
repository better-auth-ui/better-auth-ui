import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Locator } from "playwright"
import { expect, test, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

async function launchFixture(hasTouch = false) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-switch-"))
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    viteCacheDir
  })
  onTestFinished(() => site.close())
  const executablePath = process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  const browser = await chromium.launch({ executablePath })
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ hasTouch })
  page.setDefaultTimeout(8000)
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === site.origin
      ? route.continue()
      : route.abort()
  )
  const first = {
    name: "First Person",
    email: "first@example.test",
    username: "first.person",
    password: "Synthetic-First-123!"
  }
  const signup = await page.request.post(
    `${site.origin}/api/auth/sign-up/email`,
    {
      headers: { Origin: site.origin },
      data: first
    }
  )
  expect(signup.status()).toBe(200)

  return { page, site, first }
}

function hasFocus(locator: Locator) {
  return locator.evaluate((element) => {
    const focused = document.activeElement
    return (
      element === focused ||
      (element.id !== "" &&
        focused?.getAttribute("aria-activedescendant") === element.id)
    )
  })
}

test.each(["click", "touch", "keyboard"] as const)(
  "opens Switch Account via %s and restores focus on Escape",
  async (interaction) => {
    const { page, site } = await launchFixture(interaction === "touch")
    await page.goto(`${site.origin}/settings/account`)
    const account = page
      .getByRole("banner")
      .getByRole("button", { name: "Account", exact: true })
    const trigger = page.getByRole("menuitem", {
      name: "Switch Account",
      exact: true
    })
    const add = page.getByRole("menuitem", { name: "Add Account", exact: true })

    const openWithKeyboard = async () => {
      await account.press("Enter")
      await trigger.waitFor()
      await page.keyboard.press("End")
      await page.keyboard.press("ArrowUp")
      await expect.poll(() => hasFocus(trigger)).toBe(true)
      await page.keyboard.press("ArrowRight")
    }
    if (interaction === "keyboard") await openWithKeyboard()
    else if (interaction === "touch") {
      await account.tap()
      await trigger.tap()
    } else {
      await account.click()
      await trigger.click()
    }

    await add.waitFor()
    await expect.poll(() => add.getAttribute("href")).toBe("/auth/sign-in")
    await page.keyboard.press("Escape")
    await add.waitFor({ state: "hidden" })
    expect(await page.getByRole("menu").count()).toBe(1)
    await expect.poll(() => hasFocus(trigger)).toBe(true)
    await page.keyboard.press("Escape")
    await trigger.waitFor({ state: "hidden" })
    await expect.poll(() => hasFocus(account)).toBe(true)
  },
  30_000
)

test("adds a second login, switches from the header and revokes from Manage accounts", async () => {
  const { page, site, first } = await launchFixture()
  const mutations: string[][] = []
  page.on("request", (request) => {
    if (
      request
        .url()
        .startsWith(`${site.origin}/api/auth/account-settings/sessions/`)
    ) {
      const body: unknown = request.postDataJSON()
      mutations.push(body && typeof body === "object" ? Object.keys(body) : [])
    }
  })

  const openSwitcher = async () => {
    await page
      .getByRole("banner")
      .getByRole("button", { name: "Account", exact: true })
      .click()
    await page
      .getByRole("menuitem", { name: "Switch Account", exact: true })
      .hover()
  }
  await page.goto(site.origin)
  expect(
    await page.locator("#app").getAttribute("data-multi-session-plugin")
  ).toBe("{}")
  await openSwitcher()
  await page.getByRole("menuitem", { name: "Add Account" }).click()
  await page.waitForURL(`${site.origin}/auth/sign-in`)
  await page.getByLabel("Username", { exact: true }).fill(fixture.email)
  await page.getByLabel("Password", { exact: true }).fill(fixture.password)
  await page.getByRole("button", { name: "Sign In", exact: true }).click()
  await page.waitForURL(`${site.origin}/settings/account`)
  const active = (name: string) =>
    page.getByRole("button", { name: `Sign Out of ${name}`, exact: true })
  await active(fixture.name).waitFor()

  const accounts = async () => {
    const response = await page.request.get(
      `${site.origin}/api/auth/account-settings`
    )
    expect(response.status()).toBe(200)
    const { sessions } = (await response.json()) as {
      sessions: { email: string; active: boolean }[]
    }
    return sessions.map((row) => {
      expect(Object.keys(row).sort()).toStrictEqual([
        "active",
        "email",
        "image",
        "name",
        "sessionId"
      ])
      return { email: row.email, active: row.active }
    })
  }
  expect(await accounts()).toStrictEqual([
    { email: fixture.email, active: true },
    { email: first.email, active: false }
  ])
  await openSwitcher()
  await page.getByRole("menuitem", { name: first.name }).click()
  await active(first.name).waitFor()
  await page.reload()
  await active(first.name).waitFor()
  expect(await accounts()).toStrictEqual([
    { email: first.email, active: true },
    { email: fixture.email, active: false }
  ])

  await page
    .getByRole("button", { name: `Options for ${fixture.name}` })
    .click()
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("menuitem", { name: "Sign Out", exact: true }).click()
  ])
  await active(first.name).waitFor()
  await page
    .getByRole("button", { name: `Options for ${fixture.name}` })
    .waitFor({ state: "detached" })
  await page.reload()
  await active(first.name).waitFor()
  expect(await accounts()).toStrictEqual([{ email: first.email, active: true }])
  expect(mutations).toStrictEqual([["sessionId"], ["sessionId"]])
}, 45_000)
