import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, type Page } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

const endpoint = "/api/auth/security-settings/delete-account"
const entry = "/delete-account-test.ts"
const virtualEntry = `\0${entry}`

async function browserFixture(
  run: (site: { page: Page; origin: string }) => Promise<void>
) {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-delete-browser-"))
  try {
    const server = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      configFile: false,
      envDir: false,
      cacheDir,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      plugins: [
        {
          name: "isolated-danger-zone",
          resolveId: (id) => (id === entry ? virtualEntry : undefined),
          load: (id) =>
            id === virtualEntry
              ? `
          import { Effect, Layer } from "effect";
          import { BrowserHost } from "effect/ui/html";
          import { DangerZone } from "/src/components/auth/security-delete-account/danger-zone.ts";
          import { AuthSettings } from "@better-auth-ui/effect-ui";
          import { createAuthClient } from "better-auth/client";
          import { deleteUserPlugin } from "/src/components/auth/delete-user-plugin.ts";
          import { DeleteAccount } from "/src/components/auth/security-delete-account/delete-account.ts";
          import { fixtureDeleteLayer } from "/src/fixture-delete-account.ts";
          const mode = location.hash;
          const settings = AuthSettings.layer({
            authClient:createAuthClient(),
            plugins:mode === "#absent" ? [] : [deleteUserPlugin(mode === "#verification" ? {
              sendDeleteAccountVerification:true,
              localization:{deleteAccount:"Remove profile",deleteAccountDescription:"Cannot undo",deleteUserVerificationSent:"Check inbox"}
            }: {})]
          })
          BrowserHost.mount(mode === "#verification" ? DeleteAccount : DangerZone, {className:"custom"}, document.querySelector("main"), {
            head: false,
            onEmit: (event) => { document.body.dataset.outcome = event._tag }
          }).pipe(Layer.provide(mode ? settings : Layer.merge(settings,fixtureDeleteLayer)),Layer.launch, Effect.runFork);
          document.body.dataset.ready = "true";
        `
              : undefined,
          configureServer: ({ middlewares }) => {
            middlewares.use((req, res, next) => {
              if (req.url !== "/") {
                next()
                return
              }
              res.setHeader("Content-Type", "text/html")
              res.end(
                `<main></main><script type="module" src="${entry}"></script>`
              )
            })
          }
        }
      ]
    })
    try {
      await server.listen()
      const address = server.httpServer?.address()
      if (typeof address !== "object" || !address)
        throw new Error("Local browser server did not bind")
      const origin = `http://127.0.0.1:${address.port}`
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        await page.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin
            ? route.continue()
            : route.abort()
        )
        await run({ page, origin })
      } finally {
        await browser.close()
      }
    } finally {
      await server.close()
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}

test("absent plugin hides the card; standalone verification uses the client and does not sign out", async () => {
  await browserFixture(async ({ page, origin }) => {
    let sent = 0
    await page.route(`${origin}/api/auth/list-accounts**`, (route) =>
      route.fulfill({ json: [{ providerId: "credential" }] })
    )
    await page.route(`${origin}/api/auth/delete-user`, (route) => {
      sent++
      expect(
        Object.keys(route.request().postDataJSON() as object)
      ).toStrictEqual([])
      return route.fulfill({
        json: { success: true, message: "Verification email sent" }
      })
    })
    await page.goto(`${origin}/#absent`)
    await page.locator("body[data-ready]").waitFor({ timeout: 5000 })
    await page.waitForLoadState("networkidle")
    expect(await page.getByRole("button").count()).toBe(0)
    await page.goto(`${origin}/#verification`)
    await page.reload()
    const card = page.locator(".custom")
    await card
      .getByRole("button", { name: "Remove profile" })
      .click({ timeout: 5000 })
    const dialog = page.getByRole("alertdialog", { name: "Remove profile" })
    expect(await dialog.getByText("Cannot undo").count()).toBe(1)
    expect(await dialog.getByRole("textbox").count()).toBe(0)
    expect(await dialog.locator("input").count()).toBe(0)
    expect(
      await page.getByRole("heading", { name: "Danger zone" }).count()
    ).toBe(0)
    await dialog.getByRole("button", { name: "Remove profile" }).click()
    await page.getByText("Check inbox").waitFor({ timeout: 5000 })
    expect(await page.locator("body").getAttribute("data-outcome")).toBeNull()
    expect(sent).toBe(1)
  })
}, 30_000)

test("credential lookup gates confirmation; cancel, invalid password and unconfirmed replies do not delete", async () => {
  await browserFixture(async ({ page, origin }) => {
    const { promise: ready, resolve } = Promise.withResolvers<undefined>()
    let returnsConfirmed = false
    let sends = 0
    let bodiesValid = true
    const syntheticPassword = "disposable fixture form input"
    await page.route(`${origin}${endpoint}`, async (route) => {
      if (route.request().method() === "GET") {
        await ready
        await route.fulfill({ json: { needsPassword: true } })
        return
      }
      sends++
      const body: unknown = route.request().postDataJSON()
      bodiesValid &&=
        body !== null &&
        typeof body === "object" &&
        "password" in body &&
        body.password === syntheticPassword
      await route.fulfill({ json: { confirmed: returnsConfirmed } })
    })
    await page.goto(origin)
    const card = page.getByRole("region", { name: "Danger Zone" })
    const trigger = card.getByRole("button", {
      name: "Delete account",
      exact: true
    })
    await trigger.waitFor({ timeout: 5000 })
    expect(await trigger.isDisabled()).toBe(true)
    expect(sends).toBe(0)
    resolve(undefined)
    await trigger.click()
    const dialog = card.getByRole("alertdialog", { name: "Delete account" })
    const input = dialog.getByLabel("Password", { exact: true })
    const confirm = dialog.getByRole("button", {
      name: "Delete account",
      exact: true
    })
    expect(await input.getAttribute("autocomplete")).toBe("current-password")
    await confirm.click()
    expect(sends).toBe(0)
    await input.fill(syntheticPassword)
    await dialog.getByRole("button", { name: "Show password" }).click()
    expect(await input.getAttribute("type")).toBe("text")
    await dialog.getByRole("button", { name: "Hide password" }).click()
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await dialog.waitFor({ state: "hidden" })
    expect(sends).toBe(0)
    await trigger.click()
    expect(Object.is(await input.inputValue(), "")).toBe(true)
    await input.fill(syntheticPassword)
    await confirm.click()
    await dialog.getByRole("alert").waitFor()
    expect(sends).toBe(1)
    expect(await page.locator("body").getAttribute("data-outcome")).toBeNull()
    expect(await page.getByText("Your account has been deleted.").count()).toBe(
      0
    )
    expect(Object.is(await input.inputValue(), "")).toBe(true)
    returnsConfirmed = true
    await input.fill(syntheticPassword)
    await confirm.click()
    await page.getByText("Your account has been deleted.").waitFor()
    expect(await page.locator("body").getAttribute("data-outcome")).toBe(
      "AccountDeleted"
    )
    expect(sends).toBe(2)
    expect(bodiesValid).toBe(true)
    expect(new URL(page.url()).search).toBe("")
  })
}, 30_000)

test("stale credentialless account requires sign in again, never submits implicitly", async () => {
  await browserFixture(async ({ page, origin }) => {
    let sends = 0
    let bodyEmpty = false
    await page.route(`${origin}${endpoint}`, async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({ json: { needsPassword: false } })
        return
      }
      sends++
      bodyEmpty =
        Object.keys(route.request().postDataJSON() as object).length === 0
      await route.fulfill({
        status: 403,
        json: { confirmed: false, reason: "reauthentication-required" }
      })
    })
    await page.goto(origin)
    const card = page.getByRole("region", { name: "Danger Zone" })
    await card
      .getByRole("button", { name: "Delete account", exact: true })
      .click({ timeout: 5000 })
    const dialog = card.getByRole("alertdialog", { name: "Delete account" })
    expect(await dialog.getByLabel("Password", { exact: true }).count()).toBe(0)
    await dialog
      .getByRole("button", { name: "Delete account", exact: true })
      .click()
    const reauth = card.getByRole("alertdialog", { name: "Sign in again" })
    await reauth.getByRole("button", { name: "Sign in again" }).click()
    expect(await page.locator("body").getAttribute("data-outcome")).toBe(
      "ReauthenticationRequested"
    )
    expect(await page.getByText("Your account has been deleted.").count()).toBe(
      0
    )
    expect(bodyEmpty).toBe(true)
    expect(sends).toBe(1)
  })
}, 30_000)
