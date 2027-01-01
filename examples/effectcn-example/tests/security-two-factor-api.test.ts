import { DatabaseSync } from "node:sqlite"
import { base32 } from "@better-auth/utils/base32"
import { betterAuth } from "better-auth"
import { emailOTP } from "better-auth/plugins/email-otp"
import { getMigrations } from "better-auth/db/migration"
import { SecureRandom } from "effect/crypto"
import { expect, test } from "vitest"
import {
  createFixtureTwoFactor,
  fixtureTwoFactorPath
} from "../server/security-two-factor.ts"

const requestOrigin = "http://127.0.0.1:3131"
const fixtureSecret = () =>
  Buffer.from(SecureRandom.randomBytesUnsafe(32)).toString("hex")

function fixtureTotpSecret(uri: string) {
  const secret = base32.decode(new URL(uri).searchParams.get("secret") ?? "")
  const decoded = new TextDecoder().decode(secret)
  secret.fill(0)
  return decoded
}

test.each([
  "http://127.0.0.2:3131",
  "http://service.localhost:3131",
  "https://localhost:3131"
])("rejects fixture origin %s", (origin) => {
  expect(() =>
    createFixtureTwoFactor({ origin, isDisposableOwner: () => false })
  ).toThrow("Two-factor settings require the local Security fixture.")
})

const sessionCookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ")

test.each([false, true])(
  "passwordless provider account, opt-in %s",
  async (allowPasswordless) => {
    const origin = requestOrigin
    const database = new DatabaseSync(":memory:")
    try {
      let owner = ""
      let otp = ""
      const email = "passwordless@example.test"
      const settings = createFixtureTwoFactor({
        origin,
        allowPasswordless,
        isDisposableOwner: (id) => id === owner,
        receiveSignInOtp: () => Promise.resolve()
      })
      const config = {
        database,
        baseURL: origin,
        secret: fixtureSecret(),
        logger: { disabled: true },
        plugins: [
          settings.plugin,
          emailOTP({
            sendVerificationOTP: (delivery) => {
              otp = delivery.otp
              return Promise.resolve()
            }
          })
        ]
      }
      await (await getMigrations(config)).runMigrations()
      const auth = betterAuth(config)
      await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } })
      const login = await auth.api.signInEmailOTP({
        body: { email, otp },
        asResponse: true
      })
      expect(login.status).toBe(200)
      let cookie = sessionCookies(login)
      owner =
        (
          await auth.api.getSession({
            headers: new Headers({ Cookie: cookie })
          })
        )?.user.id ?? ""
      const request = (action: string, body?: object) => {
        const target = `${fixtureTwoFactorPath}/${action}`
        return settings.handle(
          new Request(`${origin}${target}`, {
            headers: {
              Cookie: cookie,
              Origin: origin,
              "Content-Type": "application/json"
            },
            ...(body && { method: "POST", body: JSON.stringify(body) })
          }),
          { auth, requestOrigin: origin, target }
        )
      }
      const status = async (enabled: boolean) => {
        const response = await request("status")
        expect(response.status).toBe(200)
        expect(await response.json()).toStrictEqual({
          enabled,
          deliveredCodeEnrollment: true,
          ...(allowPasswordless && { passwordRequired: false })
        })
      }
      await status(false)
      const activation = await request("enable", { method: "otp" })
      expect(activation.status).toBe(allowPasswordless ? 200 : 400)
      expect(activation.headers.has("Set-Cookie")).toBe(allowPasswordless)
      expect(await activation.json()).toStrictEqual(
        allowPasswordless ? { enabled: true } : { code: "BAD_REQUEST" }
      )
      if (!allowPasswordless) {
        await status(false)
        return
      }
      cookie = sessionCookies(activation)
      await status(true)
      const disabled = await request("disable", {})
      expect(disabled.status).toBe(200)
      expect(await disabled.json()).toStrictEqual({ enabled: false })
      cookie = sessionCookies(disabled)
      await status(false)
      const setup = await request("enable", { method: "totp" })
      expect(setup.status).toBe(200)
      const { setupId, totpURI } = (await setup.json()) as {
        setupId: string
        totpURI: string
      }
      const { code } = await auth.api.generateTOTP({
        body: { secret: fixtureTotpSecret(totpURI) }
      })
      const verified = await request("verify-totp", { setupId, code })
      expect(verified.status).toBe(200)
      cookie = sessionCookies(verified)
      await status(true)
      const rotated = await request("generate-backup-codes", {})
      expect(rotated.status).toBe(200)
      const result = (await rotated.json()) as { backupCodes: string[] }
      expect(result.backupCodes).toHaveLength(10)
    } finally {
      database.close()
    }
  }
)

const denied = async (response: Response, statusCode: number, code: string) => {
  expect(response.status).toBe(statusCode)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(await response.json()).toStrictEqual({ code })
}

test.each([requestOrigin, "http://localhost:3131"])(
  "real fixture enrollment, rejected operations, backup-code rotation and disabling at %s",
  async (origin) => {
    const database = new DatabaseSync(":memory:")
    try {
      const password = fixtureSecret()
      let owner = ""
      let received = false
      const capture = origin !== requestOrigin
      const settings = createFixtureTwoFactor({
        origin,
        isDisposableOwner: (id) => id === owner,
        ...(capture && {
          allowPasswordless: true,
          receiveSignInOtp: ({ email, code }) => {
            received =
              email === "two-factor@example.test" && /^\d{6}$/u.test(code)
            return Promise.resolve()
          }
        })
      })
      expect(settings.challengePaths).toStrictEqual([
        "/api/auth/two-factor/verify-totp",
        "/api/auth/two-factor/verify-backup-code",
        ...(capture
          ? ["/api/auth/two-factor/send-otp", "/api/auth/two-factor/verify-otp"]
          : [])
      ])
      const config = {
        database,
        baseURL: origin,
        secret: fixtureSecret(),
        logger: { disabled: true },
        rateLimit: { enabled: false },
        emailAndPassword: { enabled: true },
        plugins: [settings.plugin]
      }
      await (await getMigrations(config)).runMigrations()
      const auth = betterAuth(config)
      const signup = await auth.api.signUpEmail({
        body: { name: "Fixture", email: "two-factor@example.test", password },
        asResponse: true
      })
      expect(signup.status).toBe(200)
      let cookie = ""
      const receive = (response: Response) => {
        cookie = response.headers
          .getSetCookie()
          .map((value) => value.split(";", 1)[0])
          .join("; ")
      }
      receive(signup)
      owner =
        (
          await auth.api.getSession({
            headers: new Headers({ Cookie: cookie })
          })
        )?.user.id ?? ""
      const request = (
        path: string,
        body?: object,
        headers?: globalThis.Record<string, string>
      ) => {
        const target = `${fixtureTwoFactorPath}/${path}`
        return settings.handle(
          new Request(`${requestOrigin}${target}`, {
            ...(body && { method: "POST", body: JSON.stringify(body) }),
            headers: {
              Cookie: cookie,
              Origin: origin,
              "Content-Type": "application/json",
              ...headers
            }
          }),
          { target, requestOrigin, auth }
        )
      }
      const status = async (enabled: boolean) => {
        const response = await request("status")
        expect(response.status).toBe(200)
        expect(await response.json()).toStrictEqual({
          enabled,
          ...(capture && {
            passwordRequired: true,
            deliveredCodeEnrollment: true
          })
        })
      }
      await denied(
        await request("enable", { password }, { Cookie: "" }),
        401,
        "UNAUTHORIZED"
      )
      await denied(
        await request(
          "enable",
          { password },
          { Origin: "http://127.0.0.1:3132" }
        ),
        403,
        "FORBIDDEN"
      )
      if (!capture) {
        await denied(
          await request("enable", { password, method: "otp" }),
          400,
          "BAD_REQUEST"
        )
      }
      await denied(
        await request("enable", { method: "otp" }),
        400,
        "BAD_REQUEST"
      )
      await denied(
        await request("enable", { password: "not-the-fixture-password" }),
        400,
        "BAD_REQUEST"
      )
      await denied(await request("send-otp", {}), 404, "NOT_FOUND")
      await status(false)

      const started = await request("enable", { password })
      expect(started.status).toBe(200)
      expect(started.headers.get("Cache-Control")).toBe("no-store")
      expect(started.headers.has("Set-Cookie")).toBe(false)
      const setup = (await started.json()) as {
        setupId: string
        totpURI: string
        backupCodes: string[]
      }
      expect(Object.keys(setup).sort()).toStrictEqual([
        "backupCodes",
        "setupId",
        "totpURI"
      ])
      expect(setup.backupCodes).toHaveLength(10)
      const { code } = await auth.api.generateTOTP({
        body: { secret: fixtureTotpSecret(setup.totpURI) }
      })
      await denied(
        await request("verify-totp", { setupId: "other-setup", code }),
        409,
        "WRONG_STATE"
      )
      await denied(
        await request("verify-totp", { setupId: setup.setupId, code: "short" }),
        400,
        "BAD_REQUEST"
      )
      await status(false)
      const verified = await request("verify-totp", {
        setupId: setup.setupId,
        code
      })
      expect(verified.status).toBe(200)
      receive(verified)
      expect(cookie.length).toBeGreaterThan(0)
      expect(await verified.json()).toStrictEqual({ enabled: true })
      await status(true)
      expect(received).toBe(false)
      const signIn = await auth.api.signInEmail({
        body: { email: "two-factor@example.test", password },
        asResponse: true
      })
      expect(signIn.status).toBe(200)
      expect(await signIn.json()).toStrictEqual({
        twoFactorRedirect: true,
        twoFactorMethods: capture ? ["totp", "otp"] : ["totp"]
      })
      const send = capture
        ? await auth.handler(
            new Request(`${origin}/api/auth/two-factor/send-otp`, {
              method: "POST",
              headers: {
                Cookie: sessionCookies(signIn),
                Origin: origin,
                "Content-Type": "application/json"
              },
              body: "{}"
            })
          )
        : undefined
      expect(send?.status).toBe(capture ? 200 : undefined)
      expect(received).toBe(capture)
      await denied(await request("enable", { password }), 409, "WRONG_STATE")
      await denied(
        await request("generate-backup-codes", {
          password: "not-the-fixture-password"
        }),
        400,
        "BAD_REQUEST"
      )
      await denied(
        await request("disable", { password: "not-the-fixture-password" }),
        400,
        "BAD_REQUEST"
      )
      await status(true)
      expect(
        (
          await auth.api.viewBackupCodes({ body: { userId: owner } })
        ).backupCodes.every((value, i) => value === setup.backupCodes[i])
      ).toBe(true)
      await denied(
        await request("generate-backup-codes", {}),
        400,
        "BAD_REQUEST"
      )
      await denied(await request("disable", {}), 400, "BAD_REQUEST")
      const rotation = await request("generate-backup-codes", { password })
      expect(rotation.status).toBe(200)
      expect(rotation.headers.get("Cache-Control")).toBe("no-store")
      expect(rotation.headers.has("Set-Cookie")).toBe(false)
      const rotated = (await rotation.json()) as { backupCodes: string[] }
      expect(Object.keys(rotated)).toStrictEqual(["backupCodes"])
      expect(rotated.backupCodes).toHaveLength(10)
      expect(
        rotated.backupCodes.every((value) => !setup.backupCodes.includes(value))
      ).toBe(true)
      await denied(
        await request("get-totp-uri", { password }),
        404,
        "NOT_FOUND"
      )
      const disabled = await request("disable", { password })
      expect(disabled.status).toBe(200)
      receive(disabled)
      expect(cookie.length).toBeGreaterThan(0)
      expect(await disabled.json()).toStrictEqual({ enabled: false })
      await status(false)
      await denied(
        await request("generate-backup-codes", { password }),
        409,
        "WRONG_STATE"
      )
      const activated = capture
        ? await request("enable", { method: "otp", password })
        : undefined
      expect(activated?.status).toBe(capture ? 200 : undefined)
      expect(await activated?.json()).toStrictEqual(
        capture ? { enabled: true } : undefined
      )
      if (activated) {
        receive(activated)
        await status(true)
      }
    } finally {
      database.close()
    }
  }
)
