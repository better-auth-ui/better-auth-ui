import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const email = "first-password@example.test"
async function withSecurity(
  options: { enabled: boolean; entry: boolean },
  run: (page: Page, origin: string, setupCode: () => string) => Promise<void>
) {
  let login = ""
  let recovery = ""
  const app = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    ...(options.entry && {
      emailOtpEntry: {
        disableSignUp: false,
        passwordReset: options.enabled,
        receive({ type, otp }) {
          if (type === "sign-in") login = otp
        }
      }
    }),
    capturePasswordRecoveryOtp(value) {
      recovery = value
    }
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const post = (path: string, data: object) =>
        page.request.post(`${app.origin}/api/auth${path}`, {
          headers: { Origin: app.origin },
          data
        })
      const sent = options.entry
        ? await post("/email-otp/send-verification-otp", {
            email,
            type: "sign-in"
          })
        : undefined
      expect(sent?.ok()).toBe(options.entry ? true : undefined)
      const signedIn = options.entry
        ? await post("/sign-in/email-otp", { email, otp: login })
        : await post("/sign-in/email", {
            email: fixture.email,
            password: fixture.password
          })
      expect(signedIn.ok()).toBe(true)
      await page.goto(`${app.origin}/settings/security`)
      await run(page, app.origin, () => recovery)
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}

it(
  "establishes the first credential only after the private code and proves a fresh password login",
  () =>
    withSecurity(
      { enabled: true, entry: true },
      async (page, origin, setupCode) => {
        const password = crypto.randomUUID()
        await page
          .getByRole("button", { name: "Send code", exact: true })
          .click()
        const form = page.getByRole("form", {
          name: "Set password",
          exact: true
        })
        const code = form.getByLabel("Code", { exact: true })
        await code.waitFor()
        const otp = setupCode()
        expect(otp).toHaveLength(6)
        const browser = page.context().browser()
        if (!browser) throw new Error("Missing test browser")
        const freshPage = await browser.newPage()
        const signIn = () =>
          freshPage.request.post(`${origin}/api/auth/sign-in/email`, {
            headers: { Origin: origin },
            data: { email, password }
          })
        try {
          expect((await signIn()).ok()).toBe(false)
          const enter = async (value: string) => {
            await code.fill(value)
            await form
              .getByLabel("New password", { exact: true })
              .fill(password)
            await form.getByRole("button", { name: "Set password" }).click()
          }
          await enter(otp === "000000" ? "111111" : "000000")
          await page
            .getByRole("alert")
            .filter({ hasText: "Something went wrong" })
            .waitFor()
          expect((await signIn()).ok()).toBe(false)
          const accepted = page.waitForResponse(
            (r) =>
              r.url() === `${origin}/api/auth/security-settings/password/setup`
          )
          await enter(otp)
          expect((await accepted).ok()).toBe(true)
          expect((await signIn()).ok()).toBe(true)
          await freshPage.goto(`${origin}/settings/security`)
          await freshPage
            .getByLabel("Current password", { exact: true })
            .waitFor()
          expect(
            await freshPage.getByRole("form", { name: "Set password" }).count()
          ).toBe(0)
        } finally {
          await freshPage.close()
        }
      }
    ),
  30_000
)

it("keeps the credential-owner password form with the plugin absent", () =>
  withSecurity({ enabled: false, entry: false }, async (page) => {
    await page.getByLabel("Current password", { exact: true }).waitFor()
    expect(
      await page.getByRole("button", { name: "Send code", exact: true }).count()
    ).toBe(0)
  }))
