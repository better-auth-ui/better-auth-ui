import { Schema } from "effect"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"
import type { PhoneNumberDocumentOptions } from "../src/phone-number-root"

async function withPhonePage(
  options: PhoneNumberDocumentOptions | undefined,
  run: (page: Page, origin: string, privateCode: () => string) => Promise<void>,
  username = true
) {
  let code = ""
  const app = await startExample({
    port: 0,
    database: "fixture",
    ...(!username && { usernameOptions: false }),
    ...(options && {
      phoneNumberOptions: {
        ...options,
        capture: (delivery) => {
          code = delivery.code
        }
      }
    })
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      await run(await browser.newPage(), app.origin, () => code)
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}

it.each([
  { entry: "/auth/sign-in?view=document", username: false },
  { entry: "/auth/sign-in", username: true }
])(
  "opens the custom destination from the credential form at $entry",
  ({ entry, username }) =>
    withPhonePage(
      { path: "mobile" },
      async (page, origin) => {
        await page.goto(origin + entry)
        await page
          .getByLabel(username ? "Username" : "Email", { exact: true })
          .waitFor()
        await page
          .getByRole("link", { name: "Continue with Phone number" })
          .click()
        await page.waitForURL(`${origin}/auth/mobile`)
        expect(page.url()).toBe(`${origin}/auth/mobile`)
        await page.reload()
        await page.getByLabel("Phone number", { exact: true }).waitFor()
      },
      username
    )
)

it.each([undefined, { signIn: false }])(
  "does not mount an absent or disabled phone route",
  (options) =>
    withPhonePage(options, async (page, origin) => {
      await page.goto(`${origin}/auth/sign-in`)
      await page.getByLabel("Password", { exact: true }).waitFor()
      expect(
        await page
          .getByRole("link", { name: "Continue with Phone number" })
          .count()
      ).toBe(0)
      const response = await page.evaluate(async () => {
        const denied = await fetch("/auth/phone-number", { redirect: "manual" })
        return denied.status
      })
      expect(response).toBe(404)
    })
)

it.each(["/auth/sign-in", "/auth/sign-in?view=document"])(
  "renders the password-disabled phone fallback at the original URL %s",
  (entry) =>
    withPhonePage({ emailAndPasswordEnabled: false }, async (page, origin) => {
      const followSignIn = async () => {
        await page.goto(`${origin}/auth/sign-up`)
        const document = await page.evaluateHandle(() => window.document)
        await page.getByRole("link", { name: "Sign In", exact: true }).click()
        await page.waitForURL(origin + entry)
        expect(
          await document.evaluate((previous) => previous === window.document)
        ).toBe(true)
      }
      if (entry === "/auth/sign-in") await followSignIn()
      else await page.goto(origin + entry)
      await page.getByLabel("Phone number", { exact: true }).waitFor()
      expect(page.url()).toBe(origin + entry)
      expect(await page.getByLabel("Password", { exact: true }).count()).toBe(0)
    })
)

it("stays on the phone form for a wrong OTP and continues only with the confirmed session", () =>
  withPhonePage({}, async (page, origin, privateCode) => {
    const href = `${origin}/auth/phone-number`
    await page.goto(href)
    await page.getByLabel("Phone number", { exact: true }).fill("2025550100")
    await page.getByRole("button", { name: "Send code" }).click()
    const digits = page.locator('form input[inputmode="numeric"]')
    await digits.first().waitFor()
    const code = privateCode()
    expect(/^\d{6}$/u.test(code)).toBe(true)
    const enter = async (value: string) => {
      for (let index = 0; index < value.length; index++) {
        await digits.nth(index).focus()
        await page.keyboard.insertText(value.charAt(index))
      }
    }
    await enter(code === "000000" ? "111111" : "000000")
    await page.getByRole("alert").waitFor()
    expect(page.url()).toBe(href)
    const session = async (): Promise<unknown> =>
      (
        await page.request.get(
          `${origin}/api/auth/get-session?disableCookieCache=true`
        )
      ).json()
    expect(Object.is(await session(), null)).toBe(true)
    await enter(code)
    await page.waitForURL(`${origin}/settings/account`)
    const current = await session()
    const isConfirmed = Schema.is(
      Schema.Struct({
        user: Schema.Struct({
          email: Schema.Literal(fixture.email),
          id: Schema.NonEmptyString
        }),
        session: Schema.Struct({ userId: Schema.NonEmptyString })
      })
    )
    expect(
      isConfirmed(current) && current.user.id === current.session.userId
    ).toBe(true)
  }))
