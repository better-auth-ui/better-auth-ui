import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import {
  fixture,
  startExample,
  type StartExampleOptions
} from "../server/example"

type Options = Omit<
  NonNullable<StartExampleOptions["magicLinkOptions"]>,
  "receive"
>
async function withExample(
  options: Options | undefined,
  run: (page: Page, origin: string) => Promise<void>,
  username = true
) {
  const app = await startExample({
    port: 0,
    database: "fixture",
    ...(!username && { usernameOptions: false as const }),
    ...(options && { magicLinkOptions: { ...options, receive: () => {} } })
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      await run(await browser.newPage(), app.origin)
    } finally {
      await browser.close()
    }
  } finally {
    await app.close()
  }
}

it.each([false, true])(
  "uses both registered paths through reload and method switches (custom: %s)",
  (custom) => {
    const path = custom ? "email-entry" : "magic-link"
    const sentPath = custom ? "email-notice" : "magic-link-sent"
    return withExample(
      custom ? { path, sentPath } : {},
      async (page, origin) => {
        const magic = page.getByRole("link", {
          name: "Continue with Magic Link"
        })
        const send = page.getByRole("button", { name: "Send Magic Link" })
        for (const credentials of [
          "sign-up",
          "sign-in?view=document",
          "sign-up?view=document",
          "sign-in"
        ]) {
          await page.goto(`${origin}/auth/${credentials}`)
          expect(await magic.getAttribute("href")).toBe(`/auth/${path}`)
        }
        await magic.click()
        await page.waitForURL(`${origin}/auth/${path}`)
        await page.reload()
        await send.waitFor()
        await page.getByRole("link", { name: "Continue with Password" }).click()
        await page.waitForURL(`${origin}/auth/sign-in`)
        await magic.click()
        await page.getByLabel("Email", { exact: true }).fill(fixture.email)
        const [request] = await Promise.all([
          page.waitForRequest(`${origin}/api/auth/sign-in/magic-link`),
          send.click()
        ])
        expect(request.postDataJSON()).toMatchObject({
          callbackURL: "/settings/account"
        })
        await page.waitForURL(`${origin}/auth/${sentPath}`)
        await page.reload()
        await page
          .getByText(`We sent a magic link to ${fixture.email}`, {
            exact: true
          })
          .waitFor()
        await page.getByRole("link", { name: "Sign Up", exact: true }).click()
        await page.waitForURL(`${origin}/auth/sign-up`)
      },
      custom
    )
  }
)

it("redirects password-only documents to the real sign-in fallback and renders a cold confirmation", () =>
  withExample({ emailAndPasswordEnabled: false }, async (page, origin) => {
    for (const path of [
      "sign-up",
      "forgot-password",
      "reset-password",
      "reset-link-sent",
      "sign-in?view=document"
    ]) {
      await page.goto(`${origin}/auth/${path}`)
      if (!path.startsWith("sign-in"))
        await page.waitForURL(`${origin}/auth/sign-in`)
      await page.getByRole("button", { name: "Send Magic Link" }).waitFor()
      expect(
        await page.getByRole("link", { name: "Continue with Password" }).count()
      ).toBe(0)
      expect(
        await page.getByRole("link", { name: "Sign Up", exact: true }).count()
      ).toBe(0)
    }
    await page.goto(`${origin}/auth/magic-link-sent`)
    await page
      .getByText("Check your email for the magic link", { exact: true })
      .waitFor()
    expect(await page.getByRole("link", { name: /^open /iu }).count()).toBe(0)
  }))

it("initiates the configured social action with the site's callback on both sign-in hosts", () =>
  withExample({ emailAndPasswordEnabled: false }, async (page, origin) => {
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort()
    )
    for (const path of ["sign-in", "sign-in?view=document", "magic-link"]) {
      await page.goto(`${origin}/auth/${path}`)
      const provider = page.getByRole("button", {
        name: "Continue with GitHub"
      })
      const [request] = await Promise.all([
        page.waitForRequest(`${origin}/api/auth/sign-in/social`, {
          timeout: 5000
        }),
        provider.click({ timeout: 5000 })
      ])
      expect(request.method()).toBe("POST")
      expect(request.postDataJSON()).toMatchObject({
        provider: "github",
        callbackURL: "/settings/account"
      })
      await page.getByRole("alert").waitFor({ timeout: 5000 })
    }
  }))

it("leaves unregistered documents and credentials unchanged", () =>
  withExample(undefined, async (page, origin) => {
    for (const path of ["magic-link", "magic-link-sent"])
      expect((await page.request.get(`${origin}/auth/${path}`)).status()).toBe(
        404
      )
    for (const path of ["sign-in", "sign-up"]) {
      await page.goto(`${origin}/auth/${path}`)
      const placeholder = page.getByRole("button", {
        name: "Continue with Magic Link"
      })
      await placeholder.waitFor()
      expect(await placeholder.isDisabled()).toBe(true)
      expect(
        await page
          .getByRole("link", { name: "Continue with Magic Link" })
          .count()
      ).toBe(0)
    }
  }))
