import { chromium, type APIRequestContext } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

async function sessionEvidence(caller: APIRequestContext, origin: string) {
  const response = await caller.get(
    `${origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`
  )
  expect(response.status()).toBe(200)
  const snapshot: unknown = await response.json()
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    !("session" in snapshot) ||
    !snapshot.session ||
    typeof snapshot.session !== "object" ||
    !("id" in snapshot.session) ||
    typeof snapshot.session.id !== "string" ||
    !("user" in snapshot) ||
    !snapshot.user ||
    typeof snapshot.user !== "object" ||
    !("id" in snapshot.user) ||
    typeof snapshot.user.id !== "string" ||
    !("emailVerified" in snapshot.user) ||
    typeof snapshot.user.emailVerified !== "boolean"
  )
    throw new Error("Expected a signed-in session")
  return {
    sessionId: snapshot.session.id,
    userId: snapshot.user.id,
    verified: snapshot.user.emailVerified
  }
}

it("verifies the signed-in account and keeps its browser session after reload", async () => {
  const captures: string[] = []
  const example = await startExample({
    port: 0,
    database: "fixture",
    captureVerificationOtp: (code) => {
      captures.push(code)
    }
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const account = `${example.origin}/settings/account`
      const sendPath = "/api/auth/email-otp/send-verification-otp"
      const verifyPath = "/api/auth/email-otp/verify-email"
      const posts: string[] = []
      page.on("request", (request) => {
        if (request.method() === "POST")
          posts.push(new URL(request.url()).pathname)
      })
      await page.goto(`${example.origin}/auth/sign-up`)
      const signup = page.getByRole("form", { name: "Sign Up" })
      await signup
        .getByLabel("Name", { exact: true })
        .fill("Fixture verification")
      await signup
        .getByLabel("Email", { exact: true })
        .fill("browser-verification@example.test")
      await signup
        .getByLabel("Username", { exact: true })
        .fill("browser.verification")
      await signup
        .getByLabel("Password", { exact: true })
        .fill("synthetic-password")
      await signup.getByRole("button", { name: "Sign Up" }).click()
      await page.waitForURL(account)
      const before = await sessionEvidence(page.request, example.origin)
      expect(before.verified).toBe(false)
      const verifyLink = page.getByRole("link", { name: "Verify email" })
      expect(await verifyLink.count()).toBe(1)
      await verifyLink.click()
      await page.getByRole("button", { name: "Send Code" }).waitFor()
      expect(posts).toStrictEqual(["/api/auth/sign-up/email"])
      expect(captures).toHaveLength(0)
      await page.getByRole("button", { name: "Send Code" }).click()
      await page.getByText("Code request accepted.", { exact: true }).waitFor()
      await Promise.all([
        page.waitForResponse(`${example.origin}${sendPath}`),
        page.getByRole("button", { name: "Resend Code" }).click()
      ])
      await page.getByText("Code request accepted.", { exact: true }).waitFor()
      expect(captures).toHaveLength(2)
      const code = captures.pop()
      if (!code) throw new Error("The test callback did not capture a code")
      const input = page.getByLabel("Verification code")
      const confirm = page.getByRole("button", { name: "Verify Code" })
      await input.fill(code === "000000" ? "000001" : "000000")
      await confirm.click()
      await page.getByText("Could not confirm email verification.").waitFor()
      expect(page.url()).toBe(`${example.origin}/auth/verify-email`)
      await input.fill(code).catch(() => {
        throw new Error("Could not enter the fixture verification code")
      })
      await confirm.click()
      await page.waitForURL(account)
      expect((await page.reload())?.status()).toBe(200)
      expect(
        await page.getByRole("link", { name: "Verify email" }).count()
      ).toBe(0)
      const after = await sessionEvidence(page.request, example.origin)
      expect(after.verified).toBe(true)
      expect(
        after.userId === before.userId && after.sessionId === before.sessionId
      ).toBe(true)
      expect(posts).toStrictEqual([
        "/api/auth/sign-up/email",
        sendPath,
        sendPath,
        verifyPath,
        verifyPath
      ])
      const fresh = await browser.newContext()
      try {
        const response = await fresh.request.get(account, { maxRedirects: 0 })
        expect(response.status()).toBe(303)
      } finally {
        await fresh.close()
      }
    } finally {
      await browser.close()
    }
  } finally {
    captures.length = 0
    await example.close()
  }
})
