import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { request } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture, startExample } from "../server/example"
import {
  fixturePhoneNumber,
  seededPhoneNumber as phoneNumber
} from "../server/fixture-phone-number"
import {
  createFixtureTwoFactor,
  fixtureTwoFactorPath
} from "../server/security-two-factor"

const login = "/api/auth/sign-in/phone-number"
const begin = "/api/auth/phone-number/request-password-reset"
const finish = "/api/auth/phone-number/reset-password"
const session = "/api/auth/get-session?disableCookieCache=true"

async function setup(passwordSignIn: boolean, passwordReset: boolean) {
  const resetCodes: string[] = []
  const signInCodes: string[] = []
  const example = await startExample({
    port: 0,
    database: "fixture",
    renderAuthDocument: () =>
      Promise.resolve('<html><body><main id="app"></main></body></html>'),
    phoneNumberOptions: {
      passwordSignIn,
      passwordReset,
      capture: ({ code }) => {
        signInCodes.push(code)
      },
      capturePasswordReset: ({ code }) => {
        resetCodes.push(code)
      }
    }
  })
  onTestFinished(example.close)
  const api = await request.newContext({ baseURL: example.origin })
  onTestFinished(() => api.dispose())
  const sameOrigin = { Origin: example.origin }
  const post = (path: string, data: object, headers = sameOrigin) =>
    api.post(path, { data, headers })
  const current = async (): Promise<unknown> => (await api.get(session)).json()
  return { post, current, api, resetCodes, signInCodes }
}

it("admits only opted-in same-origin phone password login", async () => {
  const { api, post, current, signInCodes, resetCodes } = await setup(
    true,
    false
  )
  const data = { phoneNumber, password: fixture.password }
  const document = await (await api.get("/auth/sign-in")).text()
  expect(
    JSON.parse(
      /data-phone-number-plugin='([^']+)'/u.exec(document)?.[1] ?? "null"
    )
  ).toStrictEqual({
    signIn: true,
    path: "phone-number",
    passwordSignIn: true,
    passwordReset: false
  })
  expect((await post(begin, data)).status()).toBe(404)
  expect((await api.post(login, { data })).status()).toBe(403)
  expect((await post(`${login}?extra`, data)).status()).toBe(404)
  expect(signInCodes).toHaveLength(0)
  const unverified = await post(login, data)
  expect(unverified.status()).toBe(401)
  expect(
    Schema.is(
      Schema.Struct({ code: Schema.Literal("PHONE_NUMBER_NOT_VERIFIED") })
    )(await unverified.json())
  ).toBe(true)
  expect(await current()).toBeNull()
  expect(signInCodes).toHaveLength(1)
  expect(resetCodes).toHaveLength(0)
  const verified = await post("/api/auth/phone-number/verify", {
    phoneNumber,
    code: signInCodes[0],
    disableSession: true
  })
  expect(verified.status()).toBe(200)
  expect(
    Schema.is(
      Schema.Struct({
        token: Schema.Null,
        user: Schema.Struct({ phoneNumberVerified: Schema.Literal(true) })
      })
    )(await verified.json())
  ).toBe(true)
  expect(await current()).toBeNull()
  expect((await post(login, { ...data, password: "incorrect" })).status()).toBe(
    401
  )
  expect(await current()).toBeNull()
  expect((await post(login, data)).status()).toBe(200)
  expect(signInCodes).toHaveLength(1)
  expect(await current()).toMatchObject({
    user: { email: fixture.email, phoneNumber }
  })
})

it("only serves registered exact phone documents, independently of OTP sign-in", async () => {
  const app = await startExample({
    port: 0,
    database: "fixture",
    phoneNumberOptions: {
      signIn: false,
      passwordSignIn: true,
      passwordReset: true,
      path: "mobile",
      forgotPasswordPath: "mobile-help",
      resetPasswordPath: "mobile-reset",
      capture: () => {},
      capturePasswordReset: () => {}
    },
    renderAuthDocument: () => Promise.resolve('<main id="app"></main>')
  })
  onTestFinished(app.close)
  for (const path of ["mobile", "mobile-help", "mobile-reset"]) {
    expect((await fetch(`${app.origin}/auth/${path}`)).status).toBe(200)
    for (const suffix of ["/", "?x=1"])
      expect((await fetch(`${app.origin}/auth/${path}${suffix}`)).status).toBe(
        404
      )
  }
  for (const path of [
    "phone-number",
    "phone-number-forgot-password",
    "phone-number-reset-password"
  ])
    expect((await fetch(`${app.origin}/auth/${path}`)).status).toBe(404)
})

it("allows only an opted-in disposable session to verify its reserved phone", async () => {
  let code = ""
  const app = await startExample({
    database: "fixture",
    port: 0,
    enableSecuritySettings: true,
    twoFactorOptions: { receiveSignInOtp: () => Promise.resolve() },
    phoneNumberOptions: {
      passwordSignIn: true,
      disposableVerification: true,
      capture: (delivery) => {
        code = delivery.code
      }
    }
  })
  onTestFinished(app.close)
  const api = await request.newContext({
    baseURL: app.origin,
    extraHTTPHeaders: { Origin: app.origin }
  })
  onTestFinished(() => api.dispose())
  const number = "+12025550101"
  const post = (path: string, data: object) =>
    api.post(`/api/auth/${path}`, { data })
  const verify = (target = number) =>
    post("phone-number/verify", {
      phoneNumber: target,
      code,
      updatePhoneNumber: true
    })
  expect(
    (await post("phone-number/send-otp", { phoneNumber: number })).ok()
  ).toBe(true)
  expect((await verify()).status()).toBe(403)
  expect((await post("sign-in/email", fixture)).ok()).toBe(true)
  expect((await verify()).status()).toBe(403)
  await post("sign-out", {})
  expect(
    (
      await post("sign-up/email", {
        name: "Local mobile",
        email: "local-mobile@example.test",
        username: "local.mobile",
        password: fixture.password
      })
    ).ok()
  ).toBe(true)
  expect(
    (await post("phone-number/send-otp", { phoneNumber: number })).ok()
  ).toBe(true)
  expect((await verify(phoneNumber)).ok()).toBe(false)
  expect((await verify()).ok()).toBe(true)
  expect(await (await api.get(session)).json()).toMatchObject({
    user: { phoneNumber: number, phoneNumberVerified: true }
  })
  expect(
    (
      await api.post(`${fixtureTwoFactorPath}/enable`, {
        data: { password: fixture.password, method: "otp" }
      })
    ).ok()
  ).toBe(true)
  expect((await post("sign-out", {})).ok()).toBe(true)
  expect(
    await (
      await post("sign-in/phone-number", {
        phoneNumber: number,
        password: fixture.password
      })
    ).json()
  ).toStrictEqual({ twoFactorRedirect: true, twoFactorMethods: ["otp"] })
  expect(await (await api.get(session)).json()).toBeNull()
})

it("requires and completes the pinned provider's real second factor for phone password login", async () => {
  const database = new DatabaseSync(":memory:")
  onTestFinished(() => {
    database.close()
  })
  const origin = "http://127.0.0.1:3131"
  let owner = ""
  let phoneCode = ""
  let code = ""
  const security = createFixtureTwoFactor({
    origin,
    isDisposableOwner: (id) => id === owner,
    receiveSignInOtp: (delivery) => {
      code = delivery.code
      return Promise.resolve()
    }
  })
  const options = {
    database,
    baseURL: origin,
    secret: Buffer.from(SecureRandom.randomBytesUnsafe(32)).toString("hex"),
    logger: { disabled: true },
    emailAndPassword: { enabled: true },
    plugins: [
      fixturePhoneNumber({
        capture: (delivery) => {
          phoneCode = delivery.code
        },
        passwordSignIn: true
      }),
      security.plugin
    ]
  }
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const cookieHeaders = (response: Response) =>
    new Headers({
      Origin: origin,
      Cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(";", 1)[0])
        .join("; ")
    })
  const signup = await auth.api.signUpEmail({ body: fixture, asResponse: true })
  expect(signup.status).toBe(200)
  const headers = cookieHeaders(signup)
  owner = (await auth.api.getSession({ headers }))?.user.id ?? ""
  expect(owner.length).toBeGreaterThan(0)
  await auth.api.sendPhoneNumberOTP({ body: { phoneNumber } })
  const verifiedPhone = await auth.api.verifyPhoneNumber({
    headers,
    body: { phoneNumber, code: phoneCode, updatePhoneNumber: true }
  })
  expect(verifiedPhone.user.phoneNumberVerified).toBe(true)
  await auth.api.enableTwoFactor({
    headers,
    body: { password: fixture.password, method: "otp" }
  })
  const first = await auth.api.signInPhoneNumber({
    body: { phoneNumber, password: fixture.password },
    asResponse: true
  })
  expect(await first.json()).toStrictEqual({
    twoFactorRedirect: true,
    twoFactorMethods: ["otp"]
  })
  const pending = cookieHeaders(first)
  expect(
    await auth.api.getSession({
      headers: pending,
      query: { disableCookieCache: true }
    })
  ).toBeNull()
  await auth.api.sendTwoFactorOTP({ headers: pending, body: {} })
  const verified = await auth.api.verifyTwoFactorOTP({
    headers: pending,
    body: { code },
    asResponse: true
  })
  expect(verified.status).toBe(200)
  const current = await auth.api.getSession({
    headers: cookieHeaders(verified),
    query: { disableCookieCache: true }
  })
  expect(current?.session.userId).toBe(owner)
})

it("resets credentials without enabling login or creating a session", async () => {
  const { api, post, current, resetCodes, signInCodes } = await setup(
    false,
    true
  )
  const newPassword = `${fixture.password}-changed`
  const data = { phoneNumber, otp: "invalid", newPassword }
  expect(
    (await post(login, { phoneNumber, password: fixture.password })).status()
  ).toBe(404)
  for (const path of [begin, finish]) {
    expect((await api.post(path, { data })).status()).toBe(403)
    expect(
      (
        await post(path, data, { Origin: "http://foreign.example.test" })
      ).status()
    ).toBe(403)
    expect((await post(`${path}?extra`, data)).status()).toBe(404)
    expect(
      (await post(path, { ...data, phoneNumber: "invalid" })).status()
    ).toBe(400)
  }
  expect(resetCodes).toHaveLength(0)
  expect(
    await (await post(begin, { phoneNumber: "+12025550101" })).json()
  ).toStrictEqual({ status: true })
  expect(resetCodes).toHaveLength(0)
  expect(await (await post(begin, { phoneNumber })).json()).toStrictEqual({
    status: true
  })
  expect(resetCodes).toHaveLength(1)
  expect(signInCodes).toHaveLength(0)
  expect((await post(finish, data)).status()).toBe(400)
  expect(
    (
      await post("/api/auth/phone-number/verify", {
        phoneNumber,
        code: resetCodes[0]
      })
    ).status()
  ).toBe(400)
  expect((await post(finish, { ...data, otp: resetCodes[0] })).status()).toBe(
    200
  )
  expect((await post(finish, { ...data, otp: resetCodes[0] })).status()).toBe(
    400
  )
  expect(await current()).toBeNull()
  expect((await post("/api/auth/sign-in/email", fixture)).status()).toBe(401)
  expect(
    (
      await post("/api/auth/sign-in/email", {
        email: fixture.email,
        password: newPassword
      })
    ).status()
  ).toBe(200)
})
