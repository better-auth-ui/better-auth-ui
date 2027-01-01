import assert from "node:assert/strict"
import { chromium } from "playwright"

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:3001")
assert.equal(origin.hostname, "127.0.0.1", "Use a loopback Docs preview")
const executablePath = process.env["CHROMIUM_PATH"]
const browser = await chromium.launch(executablePath ? { executablePath } : {})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(10_000)
  const unexpected: string[] = []
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (
      (url.pathname.includes("/api/auth/") &&
        route.request().frame().parentFrame()) ||
      url.port === "4781"
    ) {
      unexpected.push(url.pathname)
      await route.abort()
    } else if (
      url.protocol.startsWith("http") &&
      url.origin !== origin.origin
    ) {
      await route.abort()
    } else {
      await route.continue()
    }
  })
  page.on("websocket", (socket) => {
    if (new URL(socket.url()).port === "4781")
      unexpected.push("DevTools socket")
  })
  const response = await page.goto(
    new URL("/docs/effectcn/components/auth/verify-email-otp", origin).href
  )
  assert.equal(response?.status(), 200)
  const ready = page.frameLocator('iframe[title="Verify Email OTP ready"]')
  await ready.getByRole("button", { name: "Send Code", exact: true }).click()
  await ready.getByText("Code request accepted.", { exact: true }).waitFor()
  await ready.getByLabel("Verification code").fill("000000")
  await ready.getByRole("button", { name: "Verify Code", exact: true }).click()
  await ready
    .getByText("Verified event emitted by the fixture. No account changed.", {
      exact: true
    })
    .waitFor()
  const rejection = page.frameLocator(
    'iframe[title="Verify Email OTP unconfirmed"]'
  )
  await rejection
    .getByRole("alert")
    .filter({ hasText: "Could not confirm email verification." })
    .waitFor()
  assert.equal(
    await rejection.getByRole("button", { name: "Resend Code" }).isEnabled(),
    true
  )
  assert.deepEqual(unexpected, [])
  console.info(
    "Rendered Docs: synthetic confirmation and retryable failure passed without Auth or inspector traffic in the stories."
  )
} finally {
  await browser.close()
}
