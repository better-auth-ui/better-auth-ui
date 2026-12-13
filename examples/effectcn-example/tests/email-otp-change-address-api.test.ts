import { Schema } from "effect"
import { request } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/account-settings/email"
const send = "/api/auth/email-otp/send-verification-otp"
const newEmail = "replacement@example.test"
const occupied = "occupied@example.test"
const ownerSchema = Schema.Struct({
  user: Schema.Struct({
    id: Schema.String,
    email: Schema.String,
    emailVerified: Schema.Boolean
  }),
  session: Schema.Struct({ userId: Schema.String })
})

async function withFixture(
  verifyCurrentEmail: boolean,
  run: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>,
  otpLength?: number
) {
  const f = await setup(verifyCurrentEmail, otpLength)
  try {
    await run(f)
  } finally {
    await f.close()
  }
}

async function setup(verifyCurrentEmail: boolean, otpLength?: number) {
  let oldCode: string | undefined
  const replacements: { email: string; code: string }[] = []
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true,
    verifyCurrentEmail,
    ...(otpLength !== undefined && {
      emailOtpEntry: {
        otpLength,
        receive({ type, email, otp }) {
          if (type === "email-verification" && email === fixture.email)
            oldCode = otp
        }
      }
    }),
    captureVerificationOtp(code) {
      oldCode = code
    },
    captureAccountEmailChangeOtp(message) {
      replacements.push(message)
    }
  })
  const client = await request.newContext({
    baseURL: server.origin,
    extraHTTPHeaders: { Origin: server.origin }
  })
  const post = (path: string, data: object) => client.post(path, { data })
  const login = (email: string) =>
    post("/api/auth/sign-in/email", { email, password: fixture.password })
  const freshOwner = async () => {
    const body: unknown = await (
      await client.get(
        "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
      )
    ).json()
    if (!Schema.is(ownerSchema)(body) || body.session.userId !== body.user.id)
      throw new Error("Expected fresh matching session owner")
    return {
      id: body.user.id,
      email: body.user.email,
      verified: body.user.emailVerified
    }
  }
  return {
    client,
    post,
    login,
    freshOwner,
    replacements,
    async currentCode() {
      expect(
        (
          await post(send, { email: fixture.email, type: "email-verification" })
        ).status()
      ).toBe(200)
      if (oldCode === undefined)
        throw new Error("Missing current-address delivery")
      const code = oldCode
      oldCode = undefined
      return code
    },
    async close() {
      await client.dispose()
      await server.close()
    }
  }
}

it("requires both purposes and persists the replacement on the original owner", () =>
  withFixture(true, async (f) => {
    expect((await f.login(fixture.email)).ok()).toBe(true)
    const before = await f.freshOwner()
    expect((await f.post(`${settings}/request`, { newEmail })).status()).toBe(
      400
    )
    expect(f.replacements).toHaveLength(0)
    const otp = await f.currentCode()
    const wrong = otp === "000000" ? "111111" : "000000"
    expect(
      (await f.post(`${settings}/request`, { newEmail, otp: wrong })).ok()
    ).toBe(false)
    expect(f.replacements).toHaveLength(0)
    expect((await f.post(`${settings}/confirm`, { newEmail, otp })).ok()).toBe(
      false
    )
    expect(await f.freshOwner()).toStrictEqual(before)
    expect(
      (
        await f.client.post(`${settings}/request`, {
          headers: { Origin: "https://other.example" },
          data: { newEmail, otp }
        })
      ).status()
    ).toBe(403)
    expect(
      (
        await f.post(`${settings}/request`, {
          newEmail: "invalid@example.com",
          otp
        })
      ).status()
    ).toBe(400)
    expect(
      await (await f.post(`${settings}/request`, { newEmail, otp })).json()
    ).toStrictEqual({ confirmed: true })
    expect(await f.freshOwner()).toStrictEqual(before)
    expect(f.replacements.map((m) => m.email)).toStrictEqual([newEmail])
    expect(
      (
        await f.post(`${settings}/confirm`, {
          newEmail,
          otp: f.replacements[0]?.code
        })
      ).status()
    ).toBe(200)
    const after = { id: before.id, email: newEmail, verified: true }
    expect(await f.freshOwner()).toStrictEqual(after)
    expect((await f.post("/api/auth/sign-out", {})).ok()).toBe(true)
    expect((await f.login(fixture.email)).ok()).toBe(false)
    expect((await f.login(newEmail)).ok()).toBe(true)
    expect(await f.freshOwner()).toStrictEqual(after)
  }))

it("accepts exactly eight digits for both addresses without consuming attempts for malformed lengths", () =>
  withFixture(
    true,
    async (f) => {
      expect((await f.login(fixture.email)).ok()).toBe(true)
      const before = await f.freshOwner()
      const current = await f.currentCode()
      expect(current).toHaveLength(8)
      async function rejectWrongLengths(path: string) {
        for (const otp of ["000000", "0000000", "000000000"])
          expect((await f.post(path, { newEmail, otp })).status()).toBe(400)
        expect(await f.freshOwner()).toStrictEqual(before)
      }
      await rejectWrongLengths(`${settings}/request`)
      expect(f.replacements).toHaveLength(0)
      expect(
        (
          await f.post(`${settings}/request`, { newEmail, otp: current })
        ).status()
      ).toBe(200)
      expect(f.replacements.map((message) => message.email)).toStrictEqual([
        newEmail
      ])
      const next = f.replacements[0]?.code
      expect(next?.length).toBe(8)
      await rejectWrongLengths(`${settings}/confirm`)
      expect(
        (await f.post(`${settings}/confirm`, { newEmail, otp: next })).status()
      ).toBe(200)
      const after = { id: before.id, email: newEmail, verified: true }
      expect(await f.freshOwner()).toStrictEqual(after)
      expect((await f.post("/api/auth/sign-out", {})).ok()).toBe(true)
      expect((await f.login(newEmail)).ok()).toBe(true)
      expect(await f.freshOwner()).toStrictEqual(after)
    },
    8
  ))

it("acknowledges an occupied destination without delivery or mutation", () =>
  withFixture(true, async (f) => {
    expect(
      (
        await f.post("/api/auth/sign-up/email", {
          email: occupied,
          username: "occupied.account",
          name: "Other fixture",
          password: "disposable-other-password"
        })
      ).ok()
    ).toBe(true)
    expect((await f.post("/api/auth/sign-out", {})).ok()).toBe(true)
    expect((await f.login(fixture.email)).ok()).toBe(true)
    const before = await f.freshOwner()
    const otp = await f.currentCode()
    expect(
      await (
        await f.post(`${settings}/request`, { newEmail: occupied, otp })
      ).json()
    ).toStrictEqual({ confirmed: true })
    expect(f.replacements).toHaveLength(0)
    expect(
      (await f.post(`${settings}/confirm`, { newEmail: occupied, otp })).ok()
    ).toBe(false)
    expect(await f.freshOwner()).toStrictEqual(before)
    expect((await f.post("/api/auth/sign-out", {})).ok()).toBe(true)
    expect((await f.login(fixture.email)).ok()).toBe(true)
    expect(await f.freshOwner()).toStrictEqual(before)
  }))

it("keeps the default request strict and new-address-only", () =>
  withFixture(false, async (f) => {
    expect((await f.login(fixture.email)).ok()).toBe(true)
    expect(
      (
        await f.post(`${settings}/request`, { newEmail, otp: "000000" })
      ).status()
    ).toBe(400)
    expect(f.replacements).toHaveLength(0)
    expect((await f.post(`${settings}/request`, { newEmail })).status()).toBe(
      200
    )
    expect(
      (
        await f.post(`${settings}/confirm`, {
          newEmail,
          otp: f.replacements[0]?.code
        })
      ).status()
    ).toBe(200)
    expect((await f.freshOwner()).email).toBe(newEmail)
  }))
