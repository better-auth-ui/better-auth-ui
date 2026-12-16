import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

async function withBrowser(
  options: Parameters<typeof startExample>[0],
  run: (page: Page, origin: string) => Promise<void>
) {
  const app = await startExample({ ...options, port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const context = await browser.newContext()
      try {
        context.setDefaultTimeout(3000)
        await run(await context.newPage(), app.origin)
      } finally {
        await context.close()
      }
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}
function digitSlots(page: Page) {
  return page
    .getByRole("textbox")
    .and(page.locator('input[inputmode="numeric"]'))
}
async function enterCode(page: Page, code: string) {
  const slots = digitSlots(page)
  await slots.first().waitFor()
  expect(
    await page
      .locator(
        'input[inputmode="numeric"][aria-hidden="true"][tabindex="-1"][name]'
      )
      .count()
  ).toBe(1)
  expect(await slots.count()).toBe(code.length)
  for (let index = 0; index < code.length; index++) {
    await slots.nth(index).focus()
    await page.keyboard.insertText(code.charAt(index))
  }
}
async function anonymous(page: Page, origin: string) {
  const response = await page.request.get(
    `${origin}/api/auth/get-session?disableRefresh=true&disableCookieCache=true`
  )
  expect(response.ok()).toBe(true)
  expect(Object.is(await response.json(), null)).toBe(true)
}

it("verifies an explicitly entered address without inferring signup delivery or signing in", async () => {
  let code = ""
  await withBrowser(
    {
      port: 0,
      database: "fixture",
      emailOtpEntry: {
        signIn: false,
        overrideDefaultEmailVerification: true,
        receive: (delivery) => {
          if (delivery.type === "email-verification") code = delivery.otp
        }
      }
    },
    async (page, origin) => {
      const href = `${origin}/auth/verify-email`
      await page.goto(href)
      const email = page.getByLabel("Email", { exact: true })
      await email.waitFor()
      expect(await email.inputValue()).toBe("")
      expect(code).toHaveLength(0)
      await email.fill(fixture.email)
      await page.getByRole("button", { name: "Send code" }).click()
      await digitSlots(page).first().waitFor()
      await page.reload()
      expect(Object.is(await email.inputValue(), fixture.email)).toBe(true)
      await page.getByRole("button", { name: "Send code" }).click()
      await digitSlots(page).first().waitFor()
      const [verification] = await Promise.all([
        page.waitForResponse(`${origin}/api/auth/email-otp/verify-email`),
        enterCode(page, code)
      ])
      expect(verification.status()).toBe(200)
      expect(
        Object.is(await verification.headerValue("set-cookie"), null)
      ).toBe(true)
      const result: unknown = await verification.json()
      expect(
        typeof result === "object" &&
          result !== null &&
          "status" in result &&
          result.status === true
      ).toBe(true)
      expect(
        typeof result === "object" &&
          result !== null &&
          Object.keys(result).sort().join(",") === "status,user" &&
          "user" in result &&
          typeof result.user === "object" &&
          result.user !== null &&
          Object.keys(result.user).sort().join(",") ===
            "email,emailVerified,id" &&
          "email" in result.user &&
          result.user.email === fixture.email &&
          "emailVerified" in result.user &&
          result.user.emailVerified === true &&
          "id" in result.user &&
          typeof result.user.id === "string" &&
          result.user.id.trim().length > 0,
        "anonymous verification must include the verified identity for SDK confirmation"
      ).toBe(true)
      await page.locator("form").waitFor({ state: "detached" })
      expect(page.url()).toBe(href)
      await anonymous(page, origin)
      await page.reload()
      expect(await email.inputValue()).toBe("")
    }
  )
}, 20_000)

it("resets on distinct clean documents, with tab-local continuation and no authenticated redirect", async () => {
  let code = ""
  await withBrowser(
    {
      port: 0,
      database: "fixture",
      emailOtpEntry: {
        signIn: false,
        passwordReset: true,
        receive: () => undefined
      },
      capturePasswordRecoveryOtp: (value) => {
        code = value
      }
    },
    async (page, origin) => {
      await page.goto(`${origin}/auth/sign-in`)
      await page.getByRole("link", { name: /forgot password/iu }).click()
      await page.waitForURL(`${origin}/auth/forgot-password`)
      await page.getByLabel("Email", { exact: true }).fill(fixture.email)
      await page.getByRole("button", { name: "Send code" }).click()
      const reset = `${origin}/auth/reset-password`
      await page.waitForURL(reset)
      await page.reload()
      await page.getByLabel("New password", { exact: true }).waitFor()
      expect(await page.getByLabel("Email", { exact: true }).count()).toBe(0)
      const other = await page.context().newPage()
      await other.goto(reset)
      await other.getByLabel("Email", { exact: true }).waitFor()
      await other.close()
      await enterCode(page, code)
      await page
        .getByLabel("New password", { exact: true })
        .fill("synthetic-reset-password")
      await page.getByRole("button", { name: "Reset Password" }).click()
      await page.waitForURL(`${origin}/auth/sign-in`)
      await anonymous(page, origin)
      await page.goto(reset)
      await page.getByLabel("Email", { exact: true }).waitFor()
    }
  )
})

it.each(["/auth/sign-in", "/auth/sign-in?view=document"])(
  "offers manual verification from %s and retains account-only verification when signed in",
  async (entry) => {
    let ownerCode = ""
    await withBrowser(
      {
        port: 0,
        database: "fixture",
        emailOtpEntry: {
          signIn: false,
          overrideDefaultEmailVerification: true,
          receive: ({ type, otp }) => {
            if (type === "email-verification") ownerCode = otp
          }
        }
      },
      async (page, origin) => {
        await page.goto(origin + entry)
        await page
          .getByRole("link", { name: "Verify Email", exact: true })
          .click()
        await page.waitForURL(`${origin}/auth/verify-email`)
        await page.getByLabel("Email", { exact: true }).waitFor()
        const login = await page.request.post(
          `${origin}/api/auth/sign-in/email`,
          {
            headers: { Origin: origin },
            data: { email: fixture.email, password: fixture.password }
          }
        )
        expect(login.ok()).toBe(true)
        await page.reload()
        await page.getByRole("button", { name: /send.*code/iu }).waitFor()
        expect(await page.getByLabel("Email", { exact: true }).count()).toBe(0)
        const post = (path: string, data: Record<string, string>) =>
          page.request.post(`${origin}/api/auth/email-otp/${path}`, {
            headers: { Origin: origin },
            data
          })
        expect(
          (
            await post("send-verification-otp", {
              type: "email-verification",
              email: fixture.email
            })
          ).ok()
        ).toBe(true)
        expect(
          (
            await post("verify-email", {
              otp: ownerCode,
              email: "other@example.test"
            })
          ).status()
        ).toBe(403)
        const verified = await post("verify-email", {
          otp: ownerCode,
          email: fixture.email
        })
        expect(verified.status()).toBe(200)
        const summary: unknown = await verified.json()
        expect(
          typeof summary === "object" &&
            summary !== null &&
            Object.keys(summary).join(",") === "status" &&
            "status" in summary &&
            summary.status === true
        ).toBe(true)
      }
    )
  }
)

it("retains the legacy verification and recovery entry points with no Email OTP plugin marker", async () => {
  await withBrowser(
    {
      port: 0,
      database: "fixture",
      capturePasswordRecoveryOtp: () => undefined
    },
    async (page, origin) => {
      await page.goto(`${origin}/auth/sign-in`)
      const recovery = page.getByRole("link", { name: /forgot password/iu })
      await recovery.waitFor()
      expect(await recovery.getAttribute("href")).toBe(
        "/auth/password-recovery-otp"
      )
      expect(
        await page
          .getByRole("link", { name: "Verify Email", exact: true })
          .count()
      ).toBe(0)
      await recovery.click()
      await page.waitForURL(`${origin}/auth/password-recovery-otp`)
      await page.getByRole("form", { name: "Password recovery" }).waitFor()
      await page.goto(`${origin}/auth/verify-email`)
      await page.getByRole("button", { name: "Send Code" }).waitFor()
      expect(await page.getByLabel("Email", { exact: true }).count()).toBe(0)
    }
  )
})

it("verifies the same signed-in owner with the configured four-digit code through the rendered form", async () => {
  let code = ""
  await withBrowser(
    {
      port: 0,
      database: "fixture",
      emailOtpEntry: {
        otpLength: 4,
        overrideDefaultEmailVerification: true,
        receive: (delivery) => {
          if (delivery.type === "email-verification") code = delivery.otp
        }
      }
    },
    async (page, origin) => {
      const login = await page.request.post(
        `${origin}/api/auth/sign-in/email`,
        {
          headers: { Origin: origin },
          data: { email: fixture.email, password: fixture.password }
        }
      )
      expect(login.ok()).toBe(true)
      async function currentOwner() {
        const response = await page.request.get(
          `${origin}/api/auth/get-session?disableRefresh=true&disableCookieCache=true`
        )
        expect(response.ok()).toBe(true)
        const { session, user } = (await response.json()) as {
          session: { id: string; userId: string }
          user: { id: string; email: string; emailVerified: boolean }
        }
        expect(session.userId === user.id && user.email === fixture.email).toBe(
          true
        )
        return {
          id: user.id,
          sessionId: session.id,
          verified: user.emailVerified
        }
      }
      const before = await currentOwner()
      expect(before.verified).toBe(false)
      await page.goto(`${origin}/auth/verify-email`)
      await page.getByRole("button", { name: /^send code$/iu }).click()
      const field = page.locator('input[autocomplete="one-time-code"]')
      await field.waitFor()
      expect(/^\d{4}$/u.test(code)).toBe(true)
      await field.fill(code)
      expect(
        await field.evaluate(
          (input) => input instanceof HTMLInputElement && input.checkValidity()
        )
      ).toBe(true)
      await page.getByRole("button", { name: /^verify code$/iu }).click()
      await page.waitForURL(`${origin}/settings/account`)
      const after = await currentOwner()
      expect(
        after.verified &&
          after.id === before.id &&
          after.sessionId === before.sessionId
      ).toBe(true)
    }
  )
})
