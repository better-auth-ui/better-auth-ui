import { base32 } from "@better-auth/utils/base32"
import { createOTP } from "@better-auth/utils/otp"
import { Schema } from "effect"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { SecureRandom } from "effect/crypto"
import { expect, it } from "vitest"
import { launcherSecurity } from "../server/launcher-security.ts"
import { neonOptions } from "../server/neon-auth.ts"

const origin = "http://localhost:3100"
const security = "/api/auth/security-settings"
const email = "security@offline.test"
const password = "synthetic-password"

function site() {
  const mail: { to: string; text: string }[] = []
  const auth = betterAuth({
    ...neonOptions({}, (message) => Promise.resolve(mail.push(message))),
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      twoFactor: [],
      apikey: [],
      passkey: []
    }),
    baseURL: origin,
    advanced: { cookiePrefix: "better-auth-effect-example" },
    secret: Buffer.from(SecureRandom.randomBytesUnsafe(32)).toString("hex")
  })
  function browser() {
    const cookies = new Map<string, string>()
    async function call(path: string, body?: object) {
      const request = new Request(new URL(path, origin), {
        headers: {
          Cookie: [...cookies.values()].join("; "),
          Origin: origin,
          "Content-Type": "application/json"
        },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      })
      const response =
        (await launcherSecurity(request, auth.handler, auth.api)) ??
        (await auth.handler(request))
      for (const cookie of response.headers.getSetCookie()) {
        cookies.set(cookie.split("=")[0] ?? "", cookie.split(";")[0] ?? "")
      }
      return response
    }
    return {
      call,
      signup: async (address = email) => {
        expect(
          (
            await call("/api/auth/sign-up/email", {
              email: address,
              password,
              name: "Example"
            })
          ).status
        ).toBe(200)
      }
    }
  }
  return { browser, mail, dispatch: auth.handler, api: auth.api }
}

it("leaves unrelated settings to the host and requires a cookie for private reads", async () => {
  const { browser, dispatch, api } = site()
  for (const path of [
    "/api/auth/get-session",
    `${security}/organization-api-keys/acme`,
    `${security}/delete-account`
  ]) {
    expect(
      await launcherSecurity(new Request(origin + path), dispatch, api)
    ).toBeUndefined()
  }
  const { call } = browser()
  for (const path of [
    "/accounts",
    "/sessions",
    "/two-factor/status",
    "/personal-api-keys"
  ]) {
    expect((await call(security + path)).status).toBe(401)
  }
})

it("projects linked accounts, protects the last credential and binds OTP delivery to the session", async () => {
  const { browser, mail } = site()
  const { call, signup } = browser()
  await signup()
  const accounts = Schema.decodeUnknownSync(
    Schema.Struct({
      email: Schema.String,
      canChangePassword: Schema.Boolean,
      linkedAccounts: Schema.Array(
        Schema.Struct({
          accountId: Schema.String,
          providerId: Schema.String,
          canUnlink: Schema.Boolean
        })
      ),
      linkableProviders: Schema.Array(Schema.String)
    })
  )(await (await call(`${security}/accounts`)).json())
  expect(accounts).toStrictEqual({
    email,
    canChangePassword: true,
    linkedAccounts: [
      {
        accountId: expect.any(String),
        providerId: "credential",
        canUnlink: false
      }
    ],
    linkableProviders: []
  })
  expect(
    (
      await call(`${security}/accounts/unlink`, {
        accountId: accounts.linkedAccounts[0]?.accountId
      })
    ).status
  ).toBe(409)
  expect(
    (
      await call(`${security}/password/recovery`, {
        method: "otp",
        email: "foreign@offline.test"
      })
    ).status
  ).toBe(400)
  expect(mail).toHaveLength(0)
  expect(
    await (
      await call(`${security}/password/recovery`, { method: "otp" })
    ).json()
  ).toStrictEqual({ confirmed: true })
  expect(mail).toStrictEqual([
    expect.objectContaining({
      to: email,
      text: expect.stringMatching(/\d{6}/u)
    })
  ])
})

it("revokes only owned other sessions, forwards password rotation cookies and signs out everywhere", async () => {
  const { browser } = site()
  const { call, signup } = browser()
  await signup()
  const other = browser()
  await other.call("/api/auth/sign-in/email", { email, password })
  const sessions: unknown = await (await call(`${security}/sessions`)).json()
  const rows = Schema.decodeUnknownSync(
    Schema.Struct({
      sessions: Schema.Array(
        Schema.Struct({ sessionId: Schema.String, current: Schema.Boolean })
      )
    })
  )(sessions).sessions
  expect(rows).toHaveLength(2)
  expect(JSON.stringify(sessions)).not.toContain("token")
  for (const { sessionId, current } of rows) {
    expect(
      (await call(`${security}/sessions/revoke`, { sessionId })).status
    ).toBe(current ? 409 : 200)
  }
  expect((await other.call(`${security}/sessions`)).status).toBe(401)
  const rotated = await call(`${security}/password`, {
    currentPassword: password,
    newPassword: "another-synthetic-password"
  })
  expect(rotated.status).toBe(200)
  expect(rotated.headers.getSetCookie().length).toBeGreaterThan(0)
  expect((await call(`${security}/sessions/revoke-others`, {})).status).toBe(
    200
  )
  expect((await call(`${security}/sessions/revoke-all`, {})).status).toBe(200)
  expect((await call(`${security}/sessions`)).status).toBe(401)
})

it("returns the personal key only once and rejects cross-user updates", async () => {
  const { browser } = site()
  const { call, signup } = browser()
  await signup()
  const path = `${security}/personal-api-keys`
  const created = await call(path, {
    action: "create",
    name: "Example",
    expiration: "30"
  })
  expect(created.status).toBe(201)
  const { key } = await created.json()
  expect(key).toStrictEqual(expect.any(String))
  const page: unknown = await (await call(path)).json()
  const { rows } = Schema.decodeUnknownSync(
    Schema.Struct({ rows: Schema.Array(Schema.Struct({ id: Schema.String })) })
  )(page)
  expect(rows).toHaveLength(1)
  expect(JSON.stringify(page)).not.toContain(key)
  const id = rows[0]?.id
  const other = browser()
  await other.signup("other@offline.test")
  expect((await other.call(path, { action: "delete", id })).ok).toBe(false)
  expect((await call(path, { action: "rename", id, name: "New" })).status).toBe(
    200
  )
  expect((await call(path, { action: "delete", id })).status).toBe(200)
  expect(await (await call(path)).json()).toStrictEqual({
    rows: [],
    hasNext: false
  })
})

it("uses native passkeys and supports authenticator setup and email MFA with session rotation", async () => {
  const { browser } = site()
  const { call, signup } = browser()
  await signup()
  expect(
    await (await call("/api/auth/passkey/list-user-passkeys")).json()
  ).toStrictEqual([])
  const path = `${security}/two-factor`
  expect(await (await call(`${path}/status`)).json()).toMatchObject({
    enabled: false,
    deliveredCodeEnrollment: true
  })
  const setup = await (
    await call(`${path}/enable`, { method: "totp", password })
  ).json()
  expect(setup).toMatchObject({
    setupId: expect.any(String),
    totpURI: expect.stringMatching(/^otpauth:/u),
    backupCodes: expect.any(Array)
  })
  expect(
    (await call(`${path}/verify-totp`, { setupId: "foreign", code: "123456" }))
      .status
  ).toBe(409)
  const { setupId, totpURI } = Schema.decodeUnknownSync(
    Schema.Struct({ setupId: Schema.String, totpURI: Schema.String })
  )(setup)
  const secret = base32.decode(
    new URL(totpURI).searchParams.get("secret") ?? ""
  )
  const code = await createOTP(new TextDecoder().decode(secret)).totp()
  expect(
    await (await call(`${path}/verify-totp`, { setupId, code })).json()
  ).toStrictEqual({ enabled: true })
  expect(
    await (await call(`${path}/generate-backup-codes`, { password })).json()
  ).toMatchObject({ backupCodes: expect.any(Array) })
  expect(
    await (await call(`${path}/disable`, { password })).json()
  ).toStrictEqual({ enabled: false })
  expect(
    await (await call(`${path}/enable`, { method: "otp", password })).json()
  ).toStrictEqual({ enabled: true })
  expect(await (await call(`${path}/status`)).json()).toMatchObject({
    enabled: true
  })
  expect(
    await (await call(`${path}/disable`, { password })).json()
  ).toStrictEqual({
    enabled: false
  })
})

it("sets a first password for the verified magic-link account and rejects replacement through setup", async () => {
  const { browser, mail } = site()
  const { call } = browser()
  expect((await call("/api/auth/sign-in/magic-link", { email })).status).toBe(
    200
  )
  const url = new URL(mail[0]?.text.match(/https?:\/\/\S+/u)?.[0] ?? "")
  expect(url.origin).toBe(origin)
  await call(url.pathname + url.search)
  expect(await (await call(`${security}/accounts`)).json()).toMatchObject({
    email,
    canChangePassword: false
  })
  expect(
    (await call(`${security}/password/recovery`, { method: "otp" })).status
  ).toBe(200)
  const otp = mail[1]?.text.match(/\d{6}/u)?.[0]
  const setup = { otp, newPassword: password }
  expect(
    await (await call(`${security}/password/setup`, setup)).json()
  ).toStrictEqual({ confirmed: true })
  expect((await call(`${security}/password/setup`, setup)).status).toBe(403)
  expect(await (await call(`${security}/accounts`)).json()).toMatchObject({
    email,
    canChangePassword: true
  })
})
