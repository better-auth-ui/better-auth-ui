import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, it } from "vitest"

it("mounts registered actions before sign-out and notifies only after the provider restores a session", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-admin-menu-"))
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
      const browser = await chromium.launch({
        executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
      })
      try {
        const page = await browser.newPage()
        const diagnostics: string[] = []
        page.on("pageerror", (error) => {
          diagnostics.push(error.message)
        })
        page.on("console", (message) => {
          if (message.type() === "error") diagnostics.push(message.text())
        })
        page.setDefaultTimeout(5000)
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url())
          if (url.href === `${origin}/fixture`)
            await route.fulfill({
              contentType: "text/html",
              body: "<main></main>"
            })
          else if (
            url.origin !== origin ||
            route.request().method() !== "GET" ||
            url.pathname.startsWith("/api/")
          )
            await route.abort()
          else await route.continue()
        })
        for (const mode of ["disabled", "ordinary", "impersonated"]) {
          await page.goto(`${origin}/fixture`)
          await page.evaluate(`(async () => {
            const { adminPlugin, adminUserMenu } = await import('/src/components/auth/admin-plugin.ts')
            const { mountUserMenus } = await import('/src/example-user-menu.ts')
            const actor = {id: 'synthetic-admin'}
            const state = document.body.dataset
            state.calls = '0'; state.restored = '0'
            const adminMenu = adminUserMenu({plugins: ${mode === "disabled" ? "[]" : "[adminPlugin({localization:{stopImpersonating:'End preview'}})]"}}, {
              session: {session: ${mode === "ordinary" ? "{}" : "{impersonatedBy:actor.id}"}},
              client: {admin:{ stopImpersonating: () => new Promise(resolve => {
                state.calls = String(Number(state.calls) + 1)
                window.finish = () => resolve(state.calls === '1' ? {data:null,error:{}} : {data:{user:actor,session:{userId:actor.id}},error:null})
              })}},
              onRestored: () => {state.restored = String(Number(state.restored) + 1)}
            })
            mountUserMenus({header: document.querySelector('main'), center: null, fixtureEnabled:false, user:{name:'Fixture'}, themes:{getTheme:()=>'dark', setTheme:theme=>{state.theme=theme}, subscribe:()=>()=>{}}, adminMenu})
          })()`)
          const trigger = page.getByRole("button", { name: "Account" })
          await trigger.focus().catch(async (cause: unknown) => {
            throw new Error(
              `${mode}: ${diagnostics.join("; ")} ${await page.locator("main").innerHTML()}`,
              { cause }
            )
          })
          await trigger.press("ArrowDown")
          const menu = page.getByRole("menu")
          await menu.waitFor()
          const item = menu.getByRole("menuitem", { name: "End preview" })
          expect(await item.count()).toBe(mode === "impersonated" ? 1 : 0)
          expect(await page.locator("body").getAttribute("data-calls")).toBe(
            "0"
          )
          if (mode !== "impersonated") continue
          expect(
            (await menu.getByRole("menuitem").allTextContents()).slice(-2)
          ).toStrictEqual(["End preview", "Sign Out"])
          const signOut = menu.getByRole("menuitem", { name: "Sign Out" })
          expect(await signOut.getAttribute("href")).toBe("/auth/sign-out")
          await menu.getByRole("tab", { name: "Light" }).click()
          expect(await page.locator("body").getAttribute("data-theme")).toBe(
            "light"
          )
          expect(await page.locator("body").getAttribute("data-restored")).toBe(
            "0"
          )
          await page.keyboard.press("Escape")
          await menu.waitFor({ state: "detached" })
          await trigger.press("ArrowDown")
          await menu.waitFor()
          await page.keyboard.press("End")
          await page.waitForFunction(
            () => document.activeElement?.textContent === "Sign Out"
          )
          await page.keyboard.press("ArrowUp")
          await page.waitForFunction(
            () => document.activeElement?.textContent === "End preview"
          )
          await page.keyboard.press("Enter")
          await page.waitForFunction(
            () => document.body.dataset["calls"] === "1"
          )
          expect(await item.getAttribute("aria-disabled")).toBe("true")
          expect(await page.locator("body").getAttribute("data-restored")).toBe(
            "0"
          )
          await page.evaluate("window.finish()")
          await menu.getByRole("alert").waitFor()
          expect(await page.locator("body").getAttribute("data-restored")).toBe(
            "0"
          )
          await item.click()
          await page.waitForFunction(
            () => document.body.dataset["calls"] === "2"
          )
          await page.evaluate("window.finish()")
          await item.waitFor({ state: "detached" })
          expect(await page.locator("body").getAttribute("data-restored")).toBe(
            "1"
          )
        }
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
