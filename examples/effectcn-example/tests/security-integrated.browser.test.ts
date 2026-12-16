import { existsSync } from "node:fs"
import { createHmac, randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { chromium, type Locator, type Route } from "playwright"
import { expect, test } from "vitest"
import { startExample } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

function authenticatorCode(encoded: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const key: number[] = []
  let carry = 0
  let bits = 0
  for (const character of encoded.replace(/(?:=)+$/u, "")) {
    const digit = alphabet.indexOf(character.toUpperCase())
    if (digit === -1) throw new Error("Invalid local authenticator setup")
    carry = carry * 32 + digit
    bits += 5
    if (bits >= 8) {
      bits -= 8
      key.push(Math.floor(carry / 2 ** bits))
      carry %= 2 ** bits
    }
  }
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac("sha1", Buffer.from(key)).update(counter).digest()
  const offset = (digest.at(-1) ?? 0) % 16
  return String((digest.readUInt32BE(offset) % 2 ** 31) % 1_000_000).padStart(
    6,
    "0"
  )
}

// Do not place private values in Playwright action names or assertion outputs.
async function input(locator: Locator, value: string) {
  await locator.evaluate(
    (node, privateValue) => {
      if (!(node instanceof HTMLInputElement))
        throw new TypeError("Expected an input")
      node.value = privateValue
      node.dispatchEvent(new Event("input", { bubbles: true }))
    },
    value,
    { timeout: 6000 }
  )
}

const statusPath = "/api/auth/get-session"
const securityPath = "/settings/security"
const signInPath = "/auth/sign-in"
const challengePath = "/auth/two-factor"
const pluginPath = "/api/auth/security-settings"
const providerChallenge = "/api/auth/two-factor/verify-totp"

test.each([
  "//offsite.invalid",
  "../settings",
  "two-factor?next=elsewhere",
  "sign-in",
  "accept-invitation"
])(
  "rejects an unsafe or reserved two-factor segment: %s",
  async (twoFactorViewPath) => {
    await expect(
      startExample({ port: 0, database: "fixture", twoFactorViewPath })
    ).rejects.toThrow("Invalid two-factor view path")
  }
)

test("keeps the new Security routes private and absent without the fixture opt-in", async () => {
  const site = await startExample({ port: 0, database: "fixture" })
  try {
    const requests = [
      fetch(`${site.origin}${challengePath}`, { redirect: "error" }),
      fetch(`${site.origin}${providerChallenge}`, {
        method: "POST",
        redirect: "error"
      }),
      fetch(`${site.origin}${pluginPath}/delete-account`, { redirect: "error" })
    ]
    for (const response of await Promise.all(requests)) {
      expect(response.status).toBe(404)
      expect(response.headers.get("Cache-Control")).toBe("no-store")
      expect(response.headers.has("Set-Cookie")).toBe(false)
    }
  } finally {
    await site.close()
  }
})

test("enrolls delivered codes from the configured Security root without delivering a sign-in code", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-delivered-"))
  let deliveries = 0
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      webAuthnLocalhost: true,
      viteCacheDir: cacheDir,
      twoFactorOptions: {
        allowPasswordless: true,
        receiveSignInOtp: () => {
          deliveries += 1
          return Promise.resolve()
        }
      }
    })
    try {
      const executablePath =
        process.env["CHROMIUM_PATH"] ??
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(7000)
        const password = `Fixture-${randomUUID()}`
        const signup = await page.request.post(
          `${site.origin}/api/auth/sign-up/email`,
          {
            headers: { Origin: site.origin },
            data: {
              email: `${randomUUID()}@synthetic.invalid`,
              name: "Disposable owner",
              username: `owner.${randomUUID().slice(0, 8)}`,
              password
            }
          }
        )
        expect(signup.ok()).toBe(true)
        await signup.dispose()
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== site.origin) return route.abort()
          if (url.pathname !== securityPath) return route.continue()
          const response = await route.fetch()
          const body = (await response.text()).replace(
            '<main id="app"',
            `<main id="app" data-two-factor-plugin='{"enrollmentMethods":["totp","otp"],"allowPasswordless":true}'`
          )
          return route.fulfill({ response, body })
        })
        await page.goto(`${site.origin}${securityPath}`)
        const card = page.getByRole("region", {
          name: "Two-Factor Authentication"
        })
        await card
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .first()
          .click()
        const dialog = card.getByRole("dialog")
        await dialog
          .getByRole("combobox", {
            name: "Choose how you want to verify future sign-ins"
          })
          .selectOption("otp")
        await input(
          dialog.getByLabel("Enter your password to continue"),
          password
        )
        await dialog
          .getByRole("button", { name: "Enable two-factor", exact: true })
          .click()
        await card
          .getByText("Two-factor authentication is on", { exact: true })
          .waitFor()
        expect(await dialog.count()).toBe(0)
        await page.reload()
        await card
          .getByRole("button", { name: "Disable two-factor", exact: true })
          .click()
        await dialog.getByLabel("Enter your password to continue").waitFor()
        expect(deliveries).toBe(0)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}, 30_000)

test.each(["email", "username"] as const)(
  "completes real MFA with %s and deletes only the disposable owner",
  async (credential) => {
    const path = credential === "email" ? "verify-device" : undefined
    const challengeHref = path ? `/auth/${path}` : challengePath
    const cacheDir = await mkdtemp(
      join(tmpdir(), "effectcn-security-integrated-")
    )
    try {
      const site = await startExampleSite({
        port: await availablePort(),
        dev: true,
        inspect: false,
        database: "fixture",
        webAuthnLocalhost: true,
        viteCacheDir: cacheDir,
        ...(path && { twoFactorViewPath: path })
      })
      try {
        const executablePath =
          process.env["CHROMIUM_PATH"] ??
          (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
        const browser = await chromium.launch(
          executablePath ? { executablePath } : {}
        )
        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(7000)
          await page.route("**/*", (route) =>
            new URL(route.request().url()).origin === site.origin
              ? route.continue()
              : route.abort()
          )
          const email = `${randomUUID()}@synthetic.invalid`
          const password = `Fixture-${randomUUID()}`
          const username = `owner.${randomUUID().slice(0, 8)}`
          const post = (endpoint: string, data: object, origin = site.origin) =>
            page.request.post(`${site.origin}${endpoint}`, {
              data,
              headers: { Origin: origin },
              maxRedirects: 0
            })
          const sessionIsPresent = async () => {
            const response = await page.request.get(
              `${site.origin}${statusPath}`,
              { maxRedirects: 0 }
            )
            return (await response.json()) !== null
          }
          for (const rejected of [
            "/auth/not-configured",
            ...(path ? [challengePath] : [])
          ]) {
            expect(
              (
                await page.request.get(site.origin + rejected, {
                  maxRedirects: 0
                })
              ).status()
            ).toBe(404)
          }
          const [guest, signup] = [
            await page.request.get(`${site.origin}${challengeHref}`, {
              maxRedirects: 0
            }),
            await post("/api/auth/sign-up/email", {
              email,
              password,
              username,
              name: "Disposable security owner"
            })
          ]
          expect(signup.ok()).toBe(true)
          await signup.dispose()
          const configureRoot = async (
            href: string,
            plugin:
              | false
              | {
                  backupCodes?: false
                  localization?: { verify?: string; twoFactorEnabled?: string }
                }
          ) => {
            await page.route(
              `${site.origin}${href}`,
              async (route) => {
                const response = await route.fetch()
                const body = (await response.text()).replace(
                  '<main id="app"',
                  `<main id="app" data-two-factor-plugin='${JSON.stringify(plugin === false ? false : { ...plugin, path })}'`
                )
                await route.fulfill({ response, body })
              },
              { times: 1 }
            )
          }
          await configureRoot(securityPath, false)
          await page.goto(`${site.origin}${securityPath}`)
          await page.getByRole("region", { name: "Danger zone" }).waitFor()
          expect(
            await page
              .getByRole("region", { name: "Two-Factor Authentication" })
              .count()
          ).toBe(0)
          await page.reload()
          const twoFactor = page.getByRole("region", {
            name: "Two-Factor Authentication"
          })
          const openEnrollment = twoFactor
            .getByRole("button", {
              name: "Enable two-factor",
              exact: true
            })
            .first()
          await openEnrollment.click({ timeout: 6000 })
          expect(guest.status()).toBe(303)
          expect(guest.headers()["cache-control"]).toBe("no-store")
          const pluginHeadings = page.getByRole("heading", {
            name: /^(Two-factor authentication|Passkeys|Personal API keys|Danger zone)$/iu
          })
          expect(await pluginHeadings.allTextContents()).toStrictEqual([
            "Two-Factor Authentication",
            "Passkeys",
            "Personal API keys",
            "Danger zone"
          ])
          const dialog = twoFactor.getByRole("dialog")
          await input(
            dialog.getByLabel("Enter your password to continue", {
              exact: true
            }),
            password
          )
          await dialog
            .getByRole("button", { name: "Enable two-factor", exact: true })
            .click()
          const setupKey = dialog.getByLabel(
            "Can't scan? Enter this setup key instead",
            { exact: true }
          )
          await setupKey.waitFor({ timeout: 5000 })
          const encoded = await setupKey.inputValue()
          await input(
            dialog.getByLabel("Authenticator code"),
            authenticatorCode(encoded)
          )
          await dialog.getByRole("button", { name: "Verify" }).click()
          await dialog
            .getByRole("heading", { name: "Backup codes", exact: true })
            .waitFor({ timeout: 5000 })
          await dialog.getByRole("button", { name: "Done" }).click()
          await twoFactor
            .getByRole("button", { name: "Disable two-factor", exact: true })
            .waitFor()

          const regenerate = twoFactor.getByRole("button", {
            name: "Regenerate backup codes"
          })
          expect(await regenerate.isEnabled()).toBe(true)
          await configureRoot(securityPath, {
            backupCodes: false,
            localization: { twoFactorEnabled: "Protection active" }
          })
          await page.reload()
          await twoFactor
            .getByText("Protection active", { exact: true })
            .waitFor()
          expect(await regenerate.count()).toBe(0)
          expect(
            await twoFactor
              .getByRole("button", {
                name: "Disable two-factor"
              })
              .isEnabled()
          ).toBe(true)

          const keyResponse = await post(`${pluginPath}/personal-api-keys`, {
            action: "create",
            name: "Disposable key",
            expiration: "never"
          })
          expect(keyResponse.status()).toBe(201)
          await keyResponse.dispose()
          await page.reload()
          await page
            .getByRole("region", { name: "Personal API keys" })
            .getByText("Disposable key", { exact: true })
            .waitFor({ timeout: 5000 })
          expect(
            (await post(providerChallenge, { code: "000000" })).status()
          ).toBe(409)
          // Replay the old cookie independently to prove provider invalidation rather than a client-only sign out.
          const oldSession = await page.context().storageState()
          expect((await post("/api/auth/sign-out", {})).ok()).toBe(true)
          expect(await sessionIsPresent()).toBe(false)
          const disabledSignIn =
            credential === "email"
              ? signInPath
              : `${signInPath}?returnTo=account`
          await configureRoot(disabledSignIn, false)
          await page.goto(`${site.origin}${disabledSignIn}`)
          await input(
            page.locator('input[name="identifier"][autocomplete~="username"]'),
            credential === "email" ? email : username
          )
          await input(page.getByLabel("Password", { exact: true }), password)
          await page
            .getByRole("button", { name: "Sign In", exact: true })
            .click()
          await page
            .getByText("Two-factor sign-in is not configured.")
            .waitFor()
          expect(page.url()).toBe(`${site.origin}${disabledSignIn}`)
          expect(await sessionIsPresent()).toBe(false)
          await configureRoot(challengeHref, false)
          await page.goto(`${site.origin}${challengeHref}`)
          await page.waitForURL(`${site.origin}${signInPath}`)
          await input(
            page.locator('input[name="identifier"][autocomplete~="username"]'),
            credential === "email" ? email : username
          )
          await input(page.getByLabel("Password", { exact: true }), password)
          await page
            .getByRole("button", { name: "Sign In", exact: true })
            .click()
          await page.waitForURL(`${site.origin}${challengeHref}`)
          await page.getByLabel("Authenticator code").waitFor()
          await configureRoot(challengeHref, {
            localization: { verify: "Confirm sign-in" }
          })
          await page.reload()
          expect(await sessionIsPresent()).toBe(false)
          expect(
            (
              await post(
                providerChallenge,
                { code: "000000" },
                site.origin.replace("localhost", "127.0.0.1")
              )
            ).status()
          ).toBe(403)
          expect(
            (await post("/api/auth/two-factor/send-otp", {})).status()
          ).toBe(404)
          expect(
            await page.getByRole("button", { name: /email.*code/iu }).count()
          ).toBe(0)
          const trust = page.getByRole("checkbox", {
            name: "Trust this device"
          })
          expect(await trust.isChecked()).toBe(false)
          for (const malformed of [
            { code: authenticatorCode(encoded), trustDevice: "true" },
            { code: authenticatorCode(encoded), extra: true },
            { code: "00000000" }
          ]) {
            expect((await post(providerChallenge, malformed)).status()).toBe(
              400
            )
            expect(await sessionIsPresent()).toBe(false)
          }
          if (credential === "email") await trust.check()
          const verificationFields: string[][] = []
          page.on("request", (request) => {
            if (new URL(request.url()).pathname === providerChallenge) {
              const payload: unknown = request.postDataJSON()
              verificationFields.push(
                payload !== null && typeof payload === "object"
                  ? Object.keys(payload).sort()
                  : []
              )
            }
          })
          const field = page.getByLabel("Authenticator code")
          const verify = page.getByRole("button", {
            name: "Confirm sign-in",
            exact: true
          })
          expect(await verify.isDisabled()).toBe(true)
          await input(field, "123")
          expect(await verify.isDisabled()).toBe(true)
          expect(verificationFields).toStrictEqual([])
          expect(await sessionIsPresent()).toBe(false)
          const pending = Promise.withResolvers<Route>()
          await page.route(
            `${site.origin}${providerChallenge}`,
            pending.resolve,
            {
              times: 1
            }
          )
          await input(field, authenticatorCode(encoded))
          const verification = await pending.promise
          try {
            expect(await verify.isDisabled()).toBe(true)
          } finally {
            await verification.continue()
          }
          await page.waitForURL(`${site.origin}/settings/account`)
          expect(verificationFields).toStrictEqual([
            credential === "email" ? ["code", "trustDevice"] : ["code"]
          ])
          const hasTrustCookie = (await page.context().cookies()).some(
            ({ name }) => name.endsWith("trust_device")
          )
          expect(hasTrustCookie).toBe(credential === "email")
          expect(await sessionIsPresent()).toBe(true)
          const checkTrustedSignIn = async () => {
            expect((await post("/api/auth/sign-out", {})).ok()).toBe(true)
            expect(await sessionIsPresent()).toBe(false)
            const trustedSignIn = await post("/api/auth/sign-in/email", {
              email,
              password
            })
            expect(trustedSignIn.ok()).toBe(true)
            await trustedSignIn.dispose()
            expect(await sessionIsPresent()).toBe(true)
          }
          if (credential === "email") await checkTrustedSignIn()
          await page.goto(`${site.origin}${securityPath}`)
          const zone = page.getByRole("region", { name: "Danger zone" })
          await zone
            .getByRole("button", { name: "Delete account", exact: true })
            .click()
          const confirm = zone.getByRole("alertdialog", {
            name: "Delete account"
          })
          await confirm.getByRole("button", { name: "Cancel" }).click()
          expect(await sessionIsPresent()).toBe(true)
          await zone
            .getByRole("button", { name: "Delete account", exact: true })
            .click()
          await input(confirm.getByLabel("Password", { exact: true }), password)
          const currentSession = await page.context().storageState()
          let confirmed = false
          await page.route(
            `${site.origin}${pluginPath}/delete-account`,
            async (route) => {
              try {
                // Read the real response before the successful browser navigation discards it.
                const response = await route.fetch({ maxRedirects: 0 })
                const confirmation: unknown = await response.json()
                confirmed =
                  typeof confirmation === "object" &&
                  confirmation !== null &&
                  "confirmed" in confirmation &&
                  confirmation.confirmed === true
                await route.fulfill({ response })
              } catch {
                await route.abort()
              }
            },
            { times: 1 }
          )
          const deletion = page.waitForResponse(
            (response) =>
              response.url().endsWith(`${pluginPath}/delete-account`) &&
              response.request().method() === "POST"
          )
          await confirm
            .getByRole("button", { name: "Delete account", exact: true })
            .click()
          const receipt = await deletion
          expect(receipt.status()).toBe(200)
          // The adapter only confirms after checking that the owner and key rows are gone.
          expect(confirmed).toBe(true)
          await page.waitForURL(`${site.origin}${signInPath}`)
          expect(await sessionIsPresent()).toBe(false)
          expect(
            (
              await page.request.get(
                `${site.origin}${pluginPath}/personal-api-keys`,
                { maxRedirects: 0 }
              )
            ).status()
          ).toBe(401)
          for (const state of [oldSession, currentSession]) {
            const context = await browser.newContext({ storageState: state })
            try {
              const read = await context.request.get(
                `${site.origin}${statusPath}`,
                { maxRedirects: 0 }
              )
              expect(Object.is(await read.json(), null)).toBe(true)
            } finally {
              await context.close()
            }
          }
          const attemptDeletedAccount = () =>
            post("/api/auth/sign-in/email", { email, password })
          let denied = await attemptDeletedAccount()
          if (denied.status() === 429) {
            // Respect the provider's login window before checking account deletion.
            const seconds = Number(denied.headers()["x-retry-after"])
            if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 10) {
              throw new Error("Unexpected sign-in retry window")
            }
            await delay(seconds * 1000 + 100)
            denied = await attemptDeletedAccount()
          }
          expect(denied.status()).toBe(401)
        } finally {
          await browser.close()
        }
      } finally {
        await site.close()
      }
    } finally {
      await rm(cacheDir, { recursive: true, force: true })
    }
  },
  40_000
)
