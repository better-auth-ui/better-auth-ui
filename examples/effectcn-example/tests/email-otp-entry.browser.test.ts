import { Schema } from "effect"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"
import type { EmailOtpDocumentOptions } from "../src/email-otp-root"

async function withEntryPage(
  options: EmailOtpDocumentOptions | undefined,
  run: (page: Page, origin: string, captured: () => string) => Promise<void>,
  username = true
) {
  let code = ""
  const app = await startExample({
    port: 0,
    database: "fixture",
    ...(!username && { usernameOptions: false }),
    ...(options && {
      emailOtpEntry: {
        ...options,
        receive: ({ otp }: { otp: string }) => {
          code = otp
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
  { entry: "/auth/sign-in", username: true },
  { entry: "/auth/sign-in?view=document", username: false }
])(
  "opens and refreshes the registered path from $entry",
  ({ entry, username }) =>
    withEntryPage(
      { path: "mail-code" },
      async (page, origin) => {
        await page.goto(origin + entry)
        await page
          .getByLabel(username ? "Username" : "Email", { exact: true })
          .waitFor()
        await page
          .getByRole("link", { name: "Continue with Email Code" })
          .click()
        await page.waitForURL(`${origin}/auth/mail-code`)
        await page.reload()
        await page.getByRole("button", { name: "Send code" }).waitFor()
        expect(
          (await page.request.get(`${origin}/auth/email-otp`)).status()
        ).toBe(404)
        await page.getByRole("link", { name: "Continue with Password" }).click()
        await page.waitForURL(`${origin}/auth/sign-in`)
        await page.getByLabel("Password", { exact: true }).waitFor()
      },
      username
    )
)

it.each(["/auth/sign-in", "/auth/sign-in?view=document"])(
  "keeps the password-disabled fallback at %s",
  (entry) =>
    withEntryPage({ emailAndPasswordEnabled: false }, async (page, origin) => {
      const followSignIn = async () => {
        await page.goto(`${origin}/auth/sign-up`)
        const previous = await page.evaluateHandle(() => window.document)
        await page.getByRole("link", { name: "Sign In", exact: true }).click()
        await page.waitForURL(origin + entry)
        expect(await previous.evaluate((doc) => doc === window.document)).toBe(
          true
        )
      }
      if (entry === "/auth/sign-in") await followSignIn()
      else await page.goto(origin + entry)
      await page.getByRole("button", { name: "Send code" }).waitFor()
      expect(page.url()).toBe(origin + entry)
      expect(
        await page.getByRole("link", { name: "Continue with Password" }).count()
      ).toBe(0)
    })
)

it("does not navigate on a wrong code and continues only with the fresh cookie session", () =>
  withEntryPage({ path: "mail-code" }, async (page, origin, captured) => {
    const href = `${origin}/auth/mail-code`
    await page.goto(href)
    await page.getByLabel("Email", { exact: true }).fill(fixture.email)
    await page.getByRole("button", { name: "Send code" }).click()
    const digits = page.locator('form input[inputmode="numeric"]')
    await digits.first().waitFor()
    const otp = captured()
    expect(/^\d{6}$/u.test(otp)).toBe(true)
    async function enter(value: string) {
      for (let i = 0; i < value.length; i++) {
        await digits.nth(i).focus()
        await page.keyboard.insertText(value.charAt(i))
      }
    }
    const session = async (): Promise<unknown> =>
      (
        await page.request.get(
          `${origin}/api/auth/get-session?disableRefresh=true&disableCookieCache=true`
        )
      ).json()
    await enter(otp === "000000" ? "111111" : "000000")
    await page.getByRole("alert").waitFor()
    expect(page.url()).toBe(href)
    expect(Object.is(await session(), null)).toBe(true)
    await enter(otp)
    await page.waitForURL(`${origin}/settings/account`)
    const current = await session()
    const confirmed = Schema.is(
      Schema.Struct({
        user: Schema.Struct({
          email: Schema.Literal(fixture.email),
          emailVerified: Schema.Literal(true),
          id: Schema.NonEmptyString
        }),
        session: Schema.Struct({ userId: Schema.NonEmptyString })
      })
    )
    expect(
      confirmed(current) && current.user.id === current.session.userId
    ).toBe(true)
  }))

it.each([undefined, { signIn: false }])(
  "preserves password login without offering or writing a disabled email code",
  (options) =>
    withEntryPage(
      options,
      async (page, origin, captured) => {
        let posts = 0
        page.on("request", (request) => {
          if (
            request.method() === "POST" &&
            new URL(request.url()).pathname.includes("email-otp")
          )
            posts++
        })
        await page.goto(`${origin}/auth/sign-in`)
        await page.getByLabel("Password", { exact: true }).waitFor()
        expect(
          await page
            .getByRole("link", { name: "Continue with Email Code" })
            .count()
        ).toBe(0)
        expect(
          (await page.request.get(`${origin}/auth/email-otp`)).status()
        ).toBe(404)
        await page.getByLabel("Email", { exact: true }).fill(fixture.email)
        await page
          .getByLabel("Password", { exact: true })
          .fill(fixture.password)
        await page.getByRole("button", { name: "Sign In", exact: true }).click()
        await page.waitForURL(`${origin}/settings/account`)
        expect(posts).toBe(0)
        expect(Object.is(captured(), "")).toBe(true)
      },
      false
    )
)
