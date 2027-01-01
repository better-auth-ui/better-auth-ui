import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"
import { startPasskeyCli } from "./fixtures/passkey-site-cli"

async function verifyPasskey({
  mode,
  runtime
}: {
  mode: "explicit" | "conditional"
  runtime: "built" | "dev CLI"
}) {
  const port = await availablePort()
  const site =
    runtime === "dev CLI"
      ? await startPasskeyCli(port)
      : await startExampleSite({
          port,
          dev: false,
          inspect: false,
          webAuthnLocalhost: true,
          database: "fixture"
        })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({ serviceWorkers: "block" })
      // Emulate only an unavailable autofill capability; WebAuthn registration
      // and assertion still run against Chromium's real credential API.
      if (mode === "explicit")
        await page.addInitScript(() => {
          Object.defineProperty(
            PublicKeyCredential,
            "isConditionalMediationAvailable",
            {
              value: () => Promise.resolve(false)
            }
          )
        })
      page.setDefaultTimeout(5000)
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === site.origin
          ? route.continue()
          : route.abort()
      )
      const readSession = async () => {
        const response = await page.request.get(
          `${site.origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`
        )
        expect(response.status()).toBe(200)
        const data = (await response.json()) as {
          session: { id: string }
          user: { id: string; email: string }
        } | null
        if (data === null) return null
        expect(data.user.email).toBe(fixture.email)
        expect(typeof data.session.id).toBe("string")
        expect(typeof data.user.id).toBe("string")
        return { session: data.session.id, user: data.user.id }
      }
      const passkey = page.getByRole("button", {
        name: "Continue with Passkey",
        exact: true
      })
      const signIn = `${site.origin}/auth/sign-in`
      await page.goto(signIn)
      await passkey.waitFor()
      await page.getByRole("link", { name: "Continue with Magic Link" }).click()
      await page.waitForURL(`${site.origin}/auth/magic-link`)
      await page.getByRole("button", { name: "Send Magic Link" }).waitFor()
      expect.soft(await passkey.isVisible()).toBe(true)
      await page.goto(signIn)
      const registration = page.getByRole("link", {
        name: "Sign Up",
        exact: true
      })
      expect(await registration.getAttribute("href")).toBe("/auth/sign-up")
      await registration.click()
      await page.waitForURL(`${site.origin}/auth/sign-up`)
      await page.getByLabel("Email", { exact: true }).waitFor()
      expect(await passkey.count()).toBe(0)

      await page.goto(signIn)
      await page.getByLabel("Username", { exact: true }).fill(fixture.email)
      await page.getByLabel("Password", { exact: true }).fill(fixture.password)
      await page.getByRole("button", { name: "Sign In", exact: true }).click()
      const account = `${site.origin}/settings/account`
      await page.waitForURL(account)
      const original = await readSession()
      if (!original) throw new Error("Missing password session")
      await page.goto(`${site.origin}/settings/security`)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("WebAuthn.enable")
      await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true
        }
      })
      const card = page.getByRole("region", { name: "Passkeys" })
      await card.getByText("No passkeys", { exact: true }).waitFor()
      await card.getByRole("button", { name: "Add passkey" }).first().click()
      const dialog = card.getByRole("dialog", { name: "Add passkey" })
      await dialog.getByRole("textbox", { name: "Name" }).fill("Local device")
      await dialog.getByRole("button", { name: "Add passkey" }).click()
      await card.getByText("Local device", { exact: true }).waitFor()

      await page.goto(`${site.origin}/auth/sign-out`)
      const endpoint = `${site.origin}/api/auth/passkey`
      const optionsUrl = `${endpoint}/generate-authenticate-options`
      // Keep the real authenticator present from the start. Pause only delivery
      // of the options request until the signed-out session has been observed.
      const signedOut = Promise.withResolvers<true>()
      if (mode === "conditional")
        await page.route(
          optionsUrl,
          async (route) => {
            await signedOut.promise
            await route.continue()
          },
          { times: 1 }
        )
      const authenticate = async () => {
        try {
          await page
            .getByRole("button", { name: "Sign Out", exact: true })
            .click()
          await page.waitForURL(signIn)
          expect(Object.is(await readSession(), null)).toBe(true)
        } finally {
          signedOut.resolve(true)
        }
        if (mode === "explicit") await passkey.click()
      }
      const [options, verification] = await Promise.all([
        page.waitForResponse(optionsUrl),
        page.waitForResponse(`${endpoint}/verify-authentication`),
        authenticate()
      ])
      expect(options.request().method()).toBe("GET")
      expect(options.status()).toBe(200)
      expect(verification.request().method()).toBe("POST")
      expect(verification.status()).toBe(200)
      await page.waitForURL(account)
      const fresh = await readSession()
      if (!fresh) throw new Error("Missing passkey session")
      expect(Object.is(fresh.user, original.user)).toBe(true)
      expect(Object.is(fresh.session, original.session)).toBe(false)
      await page.reload()
      expect(page.url()).toBe(account)
      const retained = await readSession()
      expect(Object.is(retained?.session, fresh.session)).toBe(true)
      expect(Object.is(retained?.user, fresh.user)).toBe(true)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}

it.each([
  { runtime: "built", mode: "explicit" },
  { runtime: "built", mode: "conditional" },
  { runtime: "dev CLI", mode: "explicit" },
  { runtime: "dev CLI", mode: "conditional" }
] as const)(
  "$runtime opens and retains a fresh same-user session through $mode passkey sign-in",
  verifyPasskey,
  60_000
)
