import { once } from "node:events"
import { createServer } from "node:net"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, hostname } from "../server/example"
import { startExampleSite } from "../server/run"

async function availablePort() {
  const server = createServer().listen(0, hostname)
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string")
    throw new Error("No loopback port")
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
  return address.port
}

it.each([false, true])(
  "shows the current fixture user on home before and after reload (dev=%s)",
  async (dev) => {
    const site = await startExampleSite(
      await availablePort(),
      dev,
      false,
      "fixture"
    )
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const login = await page.request.post(
          `${site.origin}/api/auth/sign-in/username`,
          {
            headers: { Origin: site.origin },
            data: { username: "fixture.account", password: fixture.password }
          }
        )
        expect(login.status()).toBe(200)
        const home = `${site.origin}/`
        const authRequests: string[] = []
        page.on("request", (r) => {
          if (new URL(r.url()).pathname.startsWith("/api/auth/"))
            authRequests.push(r.method())
        })
        for (const load of [() => page.goto(home), () => page.reload()]) {
          const response = await load()
          expect(response?.status()).toBe(200)
          expect(response?.headers()["cache-control"]).toBe("no-store")
          expect(response?.headers()["set-cookie"]).toBeUndefined()
          const header = page
            .getByRole("banner")
            .getByRole("button", { name: "Account", exact: true })
          const center = page
            .getByRole("main")
            .getByRole("button", { name: "Account", exact: true })
          await header.waitFor()
          await center.waitFor()
          expect(await center.innerText()).toContain(fixture.name)
          expect(await center.innerText()).toContain(fixture.email)
          expect(await header.innerText()).toBe("EX")
          for (const trigger of [header, center]) {
            await trigger.click()
            const menu = page.getByRole("menu")
            await menu.getByText(fixture.email, { exact: true }).waitFor()
            expect(
              await menu
                .getByRole("menuitem", { name: "Settings" })
                .getAttribute("href")
            ).toBe("/settings/account")
            expect(
              await menu
                .getByRole("menuitem", { name: "Sign Out" })
                .getAttribute("href")
            ).toBe("/auth/sign-out")
            expect(
              await menu
                .getByRole("menuitem", { name: "Sign In", exact: true })
                .count()
            ).toBe(0)
            await page.keyboard.press("Escape")
          }
        }
        expect(authRequests).toStrictEqual([])
        const guest = await browser.newPage()
        const guestHome = await guest.goto(home)
        expect(await guestHome?.text()).not.toContain(
          encodeURIComponent(fixture.email)
        )
        const guestButton = guest
          .getByRole("main")
          .getByRole("button", { name: "Account", exact: true })
        await guestButton.click()
        await guest
          .getByRole("menuitem", { name: "Sign In", exact: true })
          .waitFor()
        expect(
          await guest
            .getByRole("menuitem", { name: "Sign Out", exact: true })
            .count()
        ).toBe(0)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  },
  30_000
)
