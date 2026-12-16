import { chromium, request, type APIRequestContext } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"
import { startLocalSmtp } from "./fixtures/local-smtp/inbox"

type Inbox = Awaited<ReturnType<typeof startLocalSmtp>>
const callback = "/auth/redirect"
const account = "/settings/account"

async function withMail(run: (origin: string, inbox: Inbox) => Promise<void>) {
  if (process.env["DEBUG"] || process.env["PWDEBUG"]) {
    throw new Error("Disable debug logging for private SMTP tests")
  }
  const inbox = await startLocalSmtp()
  try {
    const app = await startExample({
      port: 0,
      database: "fixture",
      magicLinkOptions: { receive: (message) => inbox.receive(message) }
    })
    try {
      await run(app.origin, inbox)
    } finally {
      await app.close()
    }
  } finally {
    await inbox.close()
  }
}

async function session(
  client: APIRequestContext,
  origin: string
): Promise<unknown> {
  const response = await client.get(
    `${origin}/api/auth/get-session?disableRefresh=true&disableCookieCache=true`
  )
  expect(response.status()).toBe(200)
  return response.json()
}

function sessionId(data: unknown, email: string) {
  if (typeof data === "object" && data && "user" in data && "session" in data) {
    const { user, session: active } = data
    if (
      typeof user === "object" &&
      user &&
      "email" in user &&
      user.email === email &&
      "emailVerified" in user &&
      user.emailVerified === true &&
      "id" in user &&
      typeof user.id === "string" &&
      typeof active === "object" &&
      active &&
      "userId" in active &&
      active.userId === user.id &&
      "id" in active &&
      typeof active.id === "string" &&
      active.id
    )
      return active.id
  }
  throw new Error("Expected a verified SQLite session for the SMTP recipient")
}

it(
  "exchanges only the SMTP-delivered provider link for an authenticated HTTP session",
  () =>
    withMail(async (origin, inbox) => {
      const client = await request.newContext({ baseURL: origin })
      try {
        const sent = await client.post("/api/auth/sign-in/magic-link", {
          headers: { origin },
          data: { email: inbox.email, callbackURL: callback }
        })
        expect(sent.status()).toBe(200)
        expect(Object.is(await session(client, origin), null)).toBe(true)
        const link = await inbox.readLink(origin)
        const verified = await client
          .get(link, { maxRedirects: 0 })
          .catch(() => {
            throw new Error("HTTP verification request failed")
          })
        expect(verified.status()).toBe(302)
        expect(verified.headers()["location"]).toBe(origin + callback)
        sessionId(await session(client, origin), inbox.email)
      } finally {
        await client.dispose()
      }
    }),
  30_000
)

it(
  "signs in from the routed Magic Link form and keeps the recipient session after reload",
  () =>
    withMail(async (origin, inbox) => {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({ serviceWorkers: "block" })
        page.setDefaultTimeout(5000)
        await page.route("**/*", (route) =>
          new URL(route.request().url()).origin === origin
            ? route.continue()
            : route.abort()
        )
        let step = "open sign-in"
        try {
          await page.goto(`${origin}/auth/sign-in`)
          step = "click enabled Magic Link toggle"
          await page
            .getByRole("link", {
              name: "Continue with Magic Link",
              exact: true
            })
            .click()
          step = "submit addressed Magic Link form"
          await page.waitForURL(`${origin}/auth/magic-link`)
          await page.getByLabel("Email", { exact: true }).fill(inbox.email)
          await page
            .getByRole("button", { name: "Send Magic Link", exact: true })
            .click()
          step = "confirm addressed sent screen without a session"
          await page.waitForURL(`${origin}/auth/magic-link-sent`)
          await page
            .getByRole("status")
            .filter({ hasText: inbox.email })
            .waitFor()
          expect(Object.is(await session(page.request, origin), null)).toBe(
            true
          )
          step =
            "consume MIME link and visit the configured account destination"
          const delivered = await inbox.readLink(origin)
          let sawCallback = false
          page.on("request", (req) => {
            if (
              req.isNavigationRequest() &&
              req.frame() === page.mainFrame() &&
              req.url() === origin + account
            )
              sawCallback = true
          })
          await page.goto(delivered)
          await page.waitForURL(origin + account)
          expect(sawCallback).toBe(true)
          step = "confirm fresh session survives account reload"
          const initial = sessionId(
            await session(page.request, origin),
            inbox.email
          )
          await page.reload()
          await page
            .getByRole("heading", { name: "Account", exact: true })
            .waitFor()
          expect(page.url()).toBe(origin + account)
          expect(
            Object.is(
              sessionId(await session(page.request, origin), inbox.email),
              initial
            )
          ).toBe(true)
        } catch {
          // Playwright navigation errors can contain the entire bearer URL.
          throw new Error(`Routed SMTP sign-in failed: ${step}`)
        }
      } finally {
        await browser.close()
      }
    }),
  30_000
)
