import { base32 } from "@better-auth/utils/base32"
import { createOTP } from "@better-auth/utils/otp"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture, fixtureTwoFactorPage, startExample } from "../server/example"
import {
  disposablePhoneNumber,
  seededPhoneNumber
} from "../server/fixture-phone-number"
import { fixtureTwoFactorPath } from "../server/security-two-factor"

it.each(["verified", "enrolled", "unverified"] as const)(
  "authenticates with the real phone password provider; account=%s",
  async (account) => {
    const enrolled = account === "enrolled"
    const needsVerification = account === "unverified"
    let sends = 0
    let phoneCode = ""
    const app = await startExample({
      port: 0,
      database: "fixture",
      enableSecuritySettings: true,
      phoneNumberOptions: {
        signIn: needsVerification,
        passwordSignIn: true,
        disposableVerification: enrolled,
        capture: ({ code }) => {
          sends += 1
          phoneCode = code
        }
      }
    })
    onTestFinished(app.close)
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    onTestFinished(() => browser.close())
    const page = await browser.newPage({ baseURL: app.origin })
    page.setDefaultTimeout(5000)
    const post = async (path: string, data: object) => {
      const response = await page.request.post(path, {
        data,
        headers: { Origin: app.origin }
      })
      expect(response.ok()).toBe(true)
      return response
    }
    const current = async (): Promise<unknown> =>
      (
        await page.request.get("/api/auth/get-session?disableCookieCache=true")
      ).json()
    const phoneNumber = enrolled ? disposablePhoneNumber : seededPhoneNumber
    const email = enrolled ? "phone-owner@example.test" : fixture.email
    let backup = ""
    const enrollTwoFactor = async () => {
      await post("/api/auth/sign-up/email", {
        ...fixture,
        email,
        username: "disposable.phone"
      })
      await post("/api/auth/phone-number/send-otp", { phoneNumber })
      await post("/api/auth/phone-number/verify", {
        phoneNumber,
        code: phoneCode,
        updatePhoneNumber: true
      })
      const response = await post(`${fixtureTwoFactorPath}/enable`, {
        password: fixture.password
      })
      const { setupId, totpURI, backupCodes } = (await response.json()) as {
        setupId: string
        totpURI: string
        backupCodes: string[]
      }
      backup = backupCodes[0] ?? ""
      expect(backup.length).toBeGreaterThan(0)
      const bytes = base32.decode(
        new URL(totpURI).searchParams.get("secret") ?? ""
      )
      try {
        const code = await createOTP(new TextDecoder().decode(bytes)).totp()
        await post(`${fixtureTwoFactorPath}/verify-totp`, { setupId, code })
      } finally {
        bytes.fill(0)
      }
      await post("/api/auth/sign-out", {})
    }
    const verifySeededPhone = async () => {
      // Seeding a credential account does not prove ownership of its phone.
      await post("/api/auth/phone-number/send-otp", { phoneNumber })
      const verified = await post("/api/auth/phone-number/verify", {
        phoneNumber,
        code: phoneCode,
        disableSession: true
      })
      const result = (await verified.json()) as {
        user: { phoneNumberVerified: boolean }
        token: string | null
      }
      expect(result.user.phoneNumberVerified && result.token === null).toBe(
        true
      )
    }
    if (enrolled) await enrollTwoFactor()
    else if (!needsVerification) await verifySeededPhone()
    await page.goto("/auth/phone-number")
    await page
      .getByLabel("Phone number", { exact: true })
      .fill(phoneNumber.slice(2))
    if (needsVerification)
      await page.getByRole("button", { name: "Use a password" }).click()
    await page.getByLabel("Password", { exact: true }).fill(fixture.password)
    expect(await current()).toBeNull()
    await page.getByRole("button", { name: "Sign In", exact: true }).click()
    const confirmPhone = async () => {
      const digits = page.locator('form input[inputmode="numeric"]')
      await digits.first().waitFor()
      expect(new URL(page.url()).pathname).toBe("/auth/phone-number")
      expect(await current()).toBeNull()
      expect(sends).toBe(1)
      expect(/^\d{6}$/u.test(phoneCode)).toBe(true)
      for (let i = 0; i < phoneCode.length; i++) {
        await digits.nth(i).focus()
        await page.keyboard.insertText(phoneCode.charAt(i))
      }
    }
    const confirmBackupCode = async () => {
      await page.waitForURL(app.origin + fixtureTwoFactorPage)
      expect(await current()).toBeNull()
      await page.getByRole("button", { name: "Use a backup code" }).click()
      await page.locator('input[autocomplete="one-time-code"]').fill(backup)
      await page.getByRole("button", { name: "Verify", exact: true }).click()
    }
    if (needsVerification) await confirmPhone()
    if (enrolled) await confirmBackupCode()
    await page.waitForURL(`${app.origin}/settings/account`)
    expect(sends).toBe(1)
    const active = (await current()) as {
      user: { email: string; phoneNumber: string; id: string }
      session: { userId: string }
    }
    expect(
      active.user.email === email &&
        active.user.phoneNumber === phoneNumber &&
        active.user.id === active.session.userId
    ).toBe(true)
  },
  30_000
)
