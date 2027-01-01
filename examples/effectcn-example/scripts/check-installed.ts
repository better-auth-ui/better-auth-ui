import assert from "node:assert/strict"
import tailwindcss from "@tailwindcss/vite"
import { chromium } from "playwright"
import { build, preview } from "vite"

const root = process.argv[2]
assert.ok(root, "expected scratch consumer root")
await build({
  root,
  configFile: false,
  envDir: false,
  logLevel: "warn",
  plugins: [tailwindcss()]
})
const server = await preview({
  root,
  configFile: false,
  envDir: false,
  preview: { port: 0, host: "127.0.0.1" }
})
try {
  const address = server.httpServer.address()
  assert.ok(address && typeof address === "object")
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${globalThis.String(address.port)}`)
    await page.getByRole("heading", { name: "Sign In", exact: true }).waitFor()
    assert.equal(await page.locator("#app").getAttribute("data-edited"), "true")
    assert.equal(
      await page
        .locator('[data-slot="card"]')
        .evaluate((element) => getComputedStyle(element).outlineWidth),
      "2px"
    )
    const card = page.locator('[data-slot="card"]')
    const background = () =>
      card.evaluate((element) => getComputedStyle(element).backgroundColor)
    assert.equal(await background(), "oklch(1 0 0)")
    await page.locator("html").evaluate((documentRoot) => {
      documentRoot.dataset["mode"] = "dark"
    })
    assert.equal(await background(), "oklch(0.205 0 0)")
    await page
      .getByLabel("Email", { exact: true })
      .fill("synthetic@example.test")
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-password")
    await page.getByRole("button", { name: "Sign In", exact: true }).click()
    await page
      .getByRole("alert")
      .getByText("Invalid email or password")
      .waitFor()
    console.info(
      "Chromium mounted the physically installed files, applied the local CSS edit, and ran their Command."
    )
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
