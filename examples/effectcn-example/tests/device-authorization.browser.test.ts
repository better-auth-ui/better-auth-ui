import { base32 } from "@better-auth/utils/base32"
import { createOTP } from "@better-auth/utils/otp"
import { fixtureTwoFactorPath } from "../server/security-two-factor"
import { Schema } from "effect"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it("returns from sign-in, confirms each decision and revokes the resulting device session", async () => {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "device-auth-"))
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      database: "fixture",
      inspect: false,
      viteCacheDir,
      usernameOptions: false,
      deviceAuthorization: {
        path: "activate",
        userCodeLength: 6,
        localization: { approveDevice: "Allow this device?" }
      }
    })
    try {
      const browser = await chromium.launch({
        executablePath: "/usr/bin/chromium"
      })
      try {
        const page = await browser.newPage({
          viewport: { width: 320, height: 800 }
        })
        page.setDefaultTimeout(12_000)
        const origin = site.origin
        const device = `${origin}/api/auth/device`
        const sessions = `${origin}/api/auth/security-settings/sessions`
        const post = (url: string, data: object) =>
          page.request.post(url, { data, headers: { Origin: origin } })
        const client_id = "effectcn-local"
        const issue = async () => {
          const response = await post(`${device}/code`, { client_id })
          expect(response.status()).toBe(200)
          return Schema.decodeUnknownSync(
            Schema.Struct({
              verification_uri_complete: Schema.String,
              user_code: Schema.String,
              device_code: Schema.String
            })
          )(await response.json())
        }
        const poll = (device_code: string) =>
          post(`${device}/token`, {
            device_code,
            client_id,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code"
          })
        const button = (name: string) =>
          page.getByRole("button", { name, exact: true })
        const first = await issue()
        expect((await page.request.get(`${origin}/auth/device`)).status()).toBe(
          404
        )
        await page.goto(first.verification_uri_complete)
        await page.getByLabel("Email", { exact: true }).fill(fixture.email)
        await page
          .getByLabel("Password", { exact: true })
          .fill(fixture.password)
        await button("Sign In").click()
        await page.getByText("Allow this device?").waitFor()
        expect(new URL(page.url()).pathname).toBe("/auth/activate")
        await page.getByText(fixture.email, { exact: true }).waitFor()
        const read = async () =>
          Schema.decodeUnknownSync(
            Schema.Struct({
              sessions: Schema.Array(
                Schema.Struct({
                  current: Schema.Boolean,
                  sessionId: Schema.String
                })
              )
            })
          )(await (await page.request.get(sessions)).json()).sessions
        const before = await read()
        expect(before.some((row) => row.current)).toBe(true)
        await page.reload()
        await button("Deny").click()
        await page.getByText("Device Denied", { exact: true }).waitFor()
        expect((await poll(first.device_code)).status()).toBe(400)
        expect(await read()).toStrictEqual(before)
        await page.goto(`${origin}/auth/activate`)
        const field = page.getByLabel("Device code", { exact: true })
        await field.fill("123")
        expect(await button("Continue").isDisabled()).toBe(true)
        await field.fill("000000")
        await page.getByRole("alert").waitFor()
        expect(await field.inputValue()).toHaveLength(0)
        const second = await issue()
        await field.pressSequentially(second.user_code.toLowerCase())
        await button("Approve").waitFor()
        expect(
          await page.getByText(second.user_code, { exact: true }).count()
        ).toBe(1)
        expect(await read()).toStrictEqual(before)
        await button("Approve").click()
        await page.getByText("Device Approved", { exact: true }).waitFor()
        expect((await poll(second.device_code)).status()).toBe(200)
        const rows = await read()
        expect(rows).toHaveLength(before.length + 1)
        const sessionId = rows.find(
          (row) =>
            !row.current &&
            !before.some((previous) => previous.sessionId === row.sessionId)
        )?.sessionId
        expect((await post(`${sessions}/revoke`, { sessionId })).ok()).toBe(
          true
        )
        expect(await read()).toStrictEqual(before)
        let decisions = 0
        page.on("request", (request) => {
          if (request.url() === `${device}/approve`) decisions++
        })
        const email = "device-mfa@example.test"
        const password = fixture.password
        expect(
          (
            await post(`${origin}/api/auth/sign-up/email`, {
              name: "Device MFA",
              email,
              password
            })
          ).ok()
        ).toBe(true)
        const setup = await post(`${origin}${fixtureTwoFactorPath}/enable`, {
          password
        })
        expect(setup.status()).toBe(200)
        const { totpURI, setupId, backupCodes } = Schema.decodeUnknownSync(
          Schema.Struct({
            totpURI: Schema.String,
            setupId: Schema.String,
            backupCodes: Schema.Array(Schema.String)
          })
        )(await setup.json())
        const bytes = base32.decode(
          new URL(totpURI).searchParams.get("secret") ?? ""
        )
        const code = await createOTP(new TextDecoder().decode(bytes)).totp()
        bytes.fill(0)
        expect(
          (
            await post(`${origin}${fixtureTwoFactorPath}/verify-totp`, {
              setupId,
              code
            })
          ).ok()
        ).toBe(true)
        const signInWithMfa = async (entry: string, index: number) => {
          await page.context().clearCookies()
          await page.goto(entry)
          await page.getByLabel("Email", { exact: true }).fill(email)
          await page.getByLabel("Password", { exact: true }).fill(password)
          await button("Sign In").click()
          await button("Use a backup code").click()
          const backup = backupCodes[index]
          if (!backup) throw new Error("Missing disposable backup code")
          await page
            .getByLabel("Backup code", { exact: true })
            .evaluate((node, value) => {
              if (!(node instanceof HTMLInputElement))
                throw new TypeError("Expected backup field")
              node.value = value
              node.dispatchEvent(new Event("input", { bubbles: true }))
            }, backup)
          await button("Verify").click()
          await page.waitForURL(
            (url) =>
              url.pathname === "/settings/account" ||
              url.pathname === "/auth/activate",
            { waitUntil: "networkidle" }
          )
          return new URL(page.url()).pathname
        }
        const pending = await issue()
        expect(await signInWithMfa(pending.verification_uri_complete, 0)).toBe(
          "/auth/activate"
        )
        expect(
          Object.is(
            new URL(page.url()).searchParams.get("user_code"),
            pending.user_code
          )
        ).toBe(true)
        await button("Approve").waitFor()
        expect(
          await page.getByText(pending.user_code, { exact: true }).count()
        ).toBe(1)
        expect(decisions).toBe(0)
        await page.context().clearCookies()
        await button("Approve").click()
        await page.getByRole("alert").waitFor()
        expect(decisions).toBe(0)
        expect(
          await signInWithMfa(`${origin}/auth/sign-in?view=document`, 1)
        ).toBe("/settings/account")
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}, 60_000)
