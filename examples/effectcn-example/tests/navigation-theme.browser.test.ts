import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

it.each([
  {
    name: "defaults",
    options: {},
    labels: {
      appearance: "Appearance",
      theme: "Theme",
      dark: "Dark",
      system: "System"
    },
    restricted: false
  },
  {
    name: "registered overrides",
    options: {
      themes: ["system", "dark"],
      localization: {
        appearance: "Apariencia",
        theme: "Tema",
        dark: "Oscuro",
        system: "Sistema",
        light: "Claro"
      }
    },
    labels: {
      appearance: "Apariencia",
      theme: "Tema",
      dark: "Oscuro",
      system: "Sistema"
    },
    restricted: true
  }
])(
  "shares the theme between the menu and Appearance without an auth write ($name)",
  async ({ options, labels, restricted }) => {
    const app = await startExample({
      port: 0,
      database: "fixture",
      enableAccountSettings: true,
      renderAccountDocument: async () =>
        (
          await readFile(new URL("../dist/index.html", import.meta.url), "utf8")
        ).replace(
          '<main id="app"',
          `<main id="app" data-theme-plugin='${JSON.stringify(options)}'`
        )
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({ colorScheme: "light" })
        const session = await page.request.post(
          `${app.origin}/api/auth/sign-in/username`,
          {
            headers: { Origin: app.origin },
            data: { username: "fixture.account", password: fixture.password }
          }
        )
        expect(session.status()).toBe(200)
        const writes: string[] = []
        page.on("request", (request) => {
          if (!["GET", "HEAD", "OPTIONS"].includes(request.method()))
            writes.push(request.url())
        })
        await page.goto(`${app.origin}/settings/account`)
        const menu = page
          .getByRole("banner")
          .getByRole("button", { name: "Account", exact: true })
        const radio = (name: string) =>
          page.getByRole("radio", { name, exact: true })
        const tab = (name: string) =>
          page.getByRole("tab", { name, exact: true })
        const mode = () =>
          page.evaluate(() => document.documentElement.dataset["mode"])
        await page.getByRole("heading", { name: labels.appearance }).waitFor()
        const choices = page.getByRole("radiogroup", { name: labels.theme })
        await choices.waitFor()
        expect(await choices.getByRole("radio").count()).toBe(
          restricted ? 2 : 3
        )

        await menu.click()
        const tabs = page.getByRole("tablist", { name: labels.theme })
        await tabs.waitFor()
        expect(await tabs.getByRole("tab").count()).toBe(restricted ? 2 : 3)
        await tab(labels.dark).click()
        await page.keyboard.press("Escape")
        await expect.poll(() => radio(labels.dark).isChecked()).toBe(true)
        await page.reload()
        await expect.poll(() => radio(labels.dark).isChecked()).toBe(true)
        expect(await mode()).toBe("dark")
        await radio(labels.system).check()
        await expect.poll(mode).toBe("light")
        await menu.click()
        expect(await tab(labels.system).getAttribute("aria-selected")).toBe(
          "true"
        )
        await page.emulateMedia({ colorScheme: "dark" })
        await expect.poll(mode).toBe("dark")
        expect(await tab(labels.system).getAttribute("aria-selected")).toBe(
          "true"
        )
        await page.keyboard.press("Escape")
        expect(await radio(labels.system).isChecked()).toBe(true)
        expect(writes).toStrictEqual([])
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  20_000
)

it.each([
  { system: "dark", saved: undefined, expected: "dark" },
  { system: "light", saved: "Dark", expected: "dark" },
  { system: "dark", saved: "Light", expected: "light" }
] as const)(
  "paints $expected before the app bundle on navigation (system $system, choice $saved)",
  async ({ system, saved, expected }) => {
    const app = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({ colorScheme: system })
        await page.goto(app.origin)
        const selectTheme = async (savedTheme: string) => {
          await page
            .getByRole("banner")
            .getByRole("button", { name: "Account", exact: true })
            .click()
          const theme = page.getByRole("tab", { name: savedTheme, exact: true })
          await theme.click()
          expect(await theme.getAttribute("aria-selected")).toBe("true")
        }
        if (saved) await selectTheme(saved)
        const writes: string[] = []
        page.on("request", (request) => {
          if (request.method() === "POST") writes.push(request.method())
        })
        let blocked = 0
        await page.route("**/assets/index-*.js", async (route) => {
          blocked++
          await route.abort()
        })
        const signIn = await page.goto(`${app.origin}/auth/sign-in`)
        expect(signIn?.status()).toBe(200)
        expect(blocked).toBeGreaterThan(0)
        expect(await page.locator("#app form").count()).toBe(0)
        expect(await page.locator("html").getAttribute("data-mode")).toBe(
          expected
        )
        expect(
          await page
            .locator("html")
            .evaluate((root) => getComputedStyle(root).colorScheme)
        ).toBe(expected)
        expect(writes).toStrictEqual([])
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  20_000
)
