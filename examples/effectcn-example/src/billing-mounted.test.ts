import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, it } from "vitest"

it("interrupts scoped reads on a keyed switch and ignores late reads and checkout after disposal", async () => {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("stories/billing/fixture.ts", import.meta.url)
        ),
        name: "BillingFixture",
        formats: ["iife"]
      }
    }
  })
  if (!globalThis.Array.isArray(result) || !result[0])
    throw new Error("Missing browser bundle")
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3000)
    const url = "http://127.0.0.1/billing"
    await page.route("**/*", (route) =>
      route.request().url() === url
        ? route.fulfill({
            contentType: "text/html",
            body: `<button id="switch">Switch to south</button>
      <button id="reads">Resolve north</button><button id="unmount">Unmount</button>
      <button id="checkout">Finish checkout</button><output></output><main></main>`
          })
        : route.abort()
    )
    await page.goto(url)
    await page.addScriptTag({ content: result[0].output[0].code })
    const main = page.locator("main")
    const events = () => page.locator("output").textContent()
    const flush = () =>
      page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                resolve()
              })
            })
          })
      )
    for (const op of ["plans", "state"])
      await expect.poll(events).toContain(`${op}:started`)
    expect(await main.getAttribute("data-key")).toBe(
      "organization:org-north:north"
    )
    await page.locator("#switch").click()
    await main.getByText("south usage").waitFor()
    expect(await main.getAttribute("data-key")).toBe(
      "organization:org-south:south"
    )
    for (const op of ["plans", "state"])
      expect(await events()).toContain(`${op}:aborted`)
    await page.locator("#reads").click()
    for (const op of ["plans", "state"])
      await expect.poll(events).toContain(`${op}:resolved`)
    await flush()
    expect(await main.textContent()).not.toContain("north")
    expect(await main.textContent()).toContain("south usage")
    await main.getByRole("button", { name: /south Pro/u }).click()
    await expect.poll(events).toContain("checkout:south:south:monthly")
    await page.locator("#unmount").click()
    await expect.poll(events).toContain("unmounted")
    await page.locator("#checkout").click()
    await expect.poll(events).toContain("checkout:resolved")
    await flush()
    expect(page.url()).toBe(url)
  } finally {
    await browser.close()
  }
}, 30_000)
