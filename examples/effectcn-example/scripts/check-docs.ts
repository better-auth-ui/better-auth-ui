import assert from "node:assert/strict"
import { chromium, type FrameLocator, type Page } from "playwright"

const origin = "http://127.0.0.1:3001"
const executablePath = process.env["CHROMIUM_PATH"]
const browser = await chromium.launch(executablePath ? { executablePath } : {})
const storyId = "effect-ui-kit-authentication--sign-in"

const enterCredentials = async (frame: FrameLocator | Page) => {
  await frame
    .getByLabel("Email", { exact: true })
    .fill("synthetic@example.test")
  await frame.getByLabel("Password", { exact: true }).fill("synthetic-password")
  await frame.getByRole("button", { name: "Sign In", exact: true }).click()
}

try {
  const page = await browser.newPage()
  const unexpected: string[] = []
  page.on("request", (request) => {
    const url = request.url()
    if (
      /127\.0\.0\.1:4781|@effect-ui\/devtools|\/api\/auth\//u.test(url) &&
      (request.frame().parentFrame() ||
        request.frame().url().includes("/storybook/"))
    )
      unexpected.push(new URL(url).pathname)
  })
  page.on("websocket", (socket) => {
    if (socket.url().startsWith("ws://127.0.0.1:4781/"))
      unexpected.push("DevTools websocket")
  })
  await page.goto(`${origin}/docs/effectcn/components/auth/sign-in`, {
    timeout: 60_000,
    waitUntil: "networkidle"
  })
  for (const id of ["usage", "installation", "props", "events"]) {
    await page.locator(`h2#${id}`).waitFor()
  }
  for (const manager of ["npm", "pnpm", "yarn", "bun"]) {
    await page
      .getByRole("tab", { name: new globalThis.RegExp(`^${manager}$`, "iu") })
      .waitFor()
  }
  await page
    .getByRole("button", { name: "Choose documentation library" })
    .click()
  const sdk = page.getByRole("link", { name: /^Effect UI Typed Commands/u })
  await sdk.waitFor()
  assert.equal(await sdk.getAttribute("href"), "/docs/effect-ui")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Storybook", exact: true }).click()
  const storyLink = page.getByRole("menuitem", {
    name: "EffectCN",
    exact: true
  })
  await storyLink.waitFor()
  assert.equal(
    await storyLink.getAttribute("href"),
    "/storybook/effect-ui-kit/index.html"
  )
  await page.keyboard.press("Escape")
  assert.equal(
    (await page
      .getByText(
        /shadcn@latest add https:\/\/better-auth-ui\.com\/r\/effectcn\/sign-in\.json/u
      )
      .count()) > 0,
    true
  )
  const iframe = page.frameLocator('iframe[title="EffectCN Sign In Storybook"]')
  await iframe.getByRole("heading", { name: "Sign In", exact: true }).waitFor()
  const docsRoot = page.locator("html")
  for (const mode of ["dark", "light"] as const) {
    await docsRoot.evaluate((root, value) => {
      root.classList.toggle("dark", value === "dark")
    }, mode)
    await iframe.locator(`html[data-mode="${mode}"]`).waitFor()
    assert.equal(await iframe.locator("html").getAttribute("data-theme"), null)
  }
  for (const label of [
    "Continue with GitHub",
    "Continue with Google",
    "Forgot password?",
    "Sign Up"
  ]) {
    const role = label.startsWith("Continue") ? "button" : "link"
    const placeholder = iframe.getByRole(role, { name: label, exact: true })
    await placeholder.waitFor({ timeout: 5000 })
    assert.equal(await placeholder.isDisabled(), true)
  }
  await enterCredentials(iframe)
  await iframe
    .getByRole("alert")
    .getByText("Invalid email or password")
    .waitFor()
  const story = `${origin}/storybook/effect-ui-kit/iframe.html?id=${storyId}&viewMode=story`
  await page.goto(`${story}&args=outcome:pending&globals=mode:dark`)
  await page.locator('html[data-mode="dark"]').waitFor({ timeout: 5000 })
  assert.equal(
    await page
      .locator("html")
      .evaluate((root) => getComputedStyle(root).colorScheme),
    "dark"
  )
  await enterCredentials(page)
  await page.locator('button[type="submit"][aria-busy="true"]').waitFor()
  assert.equal(
    await page.getByLabel("Password", { exact: true }).isDisabled(),
    true
  )
  await page.goto(`${story}&args=outcome:accept`)
  await enterCredentials(page)
  await page
    .getByRole("status")
    .getByText("Example response accepted. No session was created.")
    .waitFor()
  assert.deepEqual(unexpected, [])
  console.info(
    "Docs renders the real Storybook iframe; rejection, pending and acceptance observed without auth or DevTools traffic."
  )
} finally {
  await browser.close()
}
