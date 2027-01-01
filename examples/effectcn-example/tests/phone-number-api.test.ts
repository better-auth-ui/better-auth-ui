import { Schema } from "effect"
import { request } from "playwright"
import { expect, it, vi } from "vitest"
import { fixture, startExample } from "../server/example"

const existing = "+12025550100"
const unknown = "+12025550101"
const send = "/api/auth/phone-number/send-otp"
const verify = "/api/auth/phone-number/verify"
const fresh = "/api/auth/get-session?disableCookieCache=true"

const user = Schema.Struct({
  id: Schema.NonEmptyString,
  email: Schema.String,
  phoneNumber: Schema.optional(Schema.String),
  phoneNumberVerified: Schema.optional(Schema.Boolean)
})
const signedIn = Schema.decodeUnknownSync(
  Schema.Struct({
    user,
    session: Schema.Struct({ userId: Schema.NonEmptyString })
  })
)
const verifiedWithoutSession = Schema.decodeUnknownSync(
  Schema.Struct({
    user,
    token: Schema.Null
  })
)

async function setup(
  onTestFinished: (cleanup: () => Promise<void>) => void,
  mode: "absent" | "existing" | "signup"
) {
  const codes: string[] = []
  const example = await startExample({
    port: 0,
    database: "fixture",
    ...(mode !== "absent" && {
      phoneNumberOptions: {
        capture: (delivery: { phoneNumber: string; code: string }) => {
          codes.push(delivery.code)
        },
        signUpOnVerification: mode === "signup"
      }
    })
  })
  const api = await request.newContext({ baseURL: example.origin })
  onTestFinished(async () => {
    await api.dispose()
    await example.close()
  })
  const headers = { Origin: example.origin }
  const post = (path: string, data: Record<string, unknown>) =>
    api.post(path, { data, headers })
  const issue = async (phoneNumber: string) => {
    const count = codes.length
    const sent = await post(send, { phoneNumber })
    expect(sent.status()).toBe(200)
    expect(await sent.json()).toStrictEqual({ message: "code sent" })
    expect(codes).toHaveLength(count + 1)
    const code = codes[count] ?? ""
    expect(/^\d{6}$/u.test(code)).toBe(true)
    return code
  }
  const session = async (): Promise<unknown> => (await api.get(fresh)).json()
  return { api, headers, codes, issue, post, session }
}

it.each([
  [undefined, undefined],
  [{}, "/auth/phone-number"],
  [{ path: "mobile" }, "/auth/mobile"],
  [{ signIn: false }, undefined]
] as const)(
  "serves only the enabled sign-in document for %j",
  async (config, href) => {
    const example = await startExample({
      port: 0,
      database: "fixture",
      renderAuthDocument: () =>
        Promise.resolve(
          '<html><head></head><body><main id="app"></main></body></html>'
        ),
      ...(config && {
        phoneNumberOptions: {
          ...config,
          capture: () => {},
          signUpOnVerification: true
        }
      })
    })
    try {
      const get = (path: string) => fetch(example.origin + path)
      const entry = await (await get("/auth/sign-in")).text()
      const marker = /data-phone-number-plugin='([^']+)'/u
      const serialized = marker.exec(entry)?.[1]
      expect(
        serialized === undefined ? undefined : JSON.parse(serialized)
      ).toStrictEqual(
        config ? { signIn: true, path: "phone-number", ...config } : undefined
      )
      for (const path of [
        "/auth/phone-number",
        "/auth/mobile",
        "/auth/mobile/",
        "/auth/mobile?extra",
        "/auth/phone-number-forgot-password"
      ]) {
        const response = await get(path)
        expect(response.status).toBe(path === href ? 200 : 404)
        expect(marker.exec(await response.text())?.[1]).toBe(
          path === href ? serialized : undefined
        )
      }
    } finally {
      await example.close()
    }
  }
)

it("disables the real password provider while keeping the seeded synthetic phone identity", async ({
  onTestFinished
}) => {
  let code = ""
  const example = await startExample({
    port: 0,
    database: "fixture",
    phoneNumberOptions: {
      emailAndPasswordEnabled: false,
      capture: (delivery) => {
        code = delivery.code
      }
    }
  })
  onTestFinished(example.close)
  const api = await request.newContext({
    baseURL: example.origin,
    extraHTTPHeaders: { Origin: example.origin }
  })
  onTestFinished(() => api.dispose())
  const password = await api.post("/api/auth/sign-in/email", { data: fixture })
  expect(password.status()).toBe(400)
  expect(await password.json()).toMatchObject({
    code: "EMAIL_PASSWORD_DISABLED"
  })
  expect(Object.is(await (await api.get(fresh)).json(), null)).toBe(true)
  expect(
    (await api.post(send, { data: { phoneNumber: existing } })).status()
  ).toBe(200)
  expect(
    (await api.post(verify, { data: { phoneNumber: existing, code } })).status()
  ).toBe(200)
  expect(signedIn(await (await api.get(fresh)).json()).user.email).toBe(
    fixture.email
  )
})

it("keeps legacy email login and no phone endpoints without registration", async ({
  onTestFinished
}) => {
  const { post, session } = await setup(onTestFinished, "absent")
  for (const path of [send, verify]) {
    expect((await post(path, { phoneNumber: existing })).status()).toBe(404)
  }
  expect(await session()).toBeNull()
  expect((await post("/api/auth/sign-in/email", fixture)).status()).toBe(200)
  expect(signedIn(await session()).user.email).toBe(fixture.email)
})

it("admits only exact same-origin code requests and reserved numbers", async ({
  onTestFinished
}) => {
  const { api, headers, codes, post, session } = await setup(
    onTestFinished,
    "existing"
  )
  const data = { phoneNumber: existing, code: "invalid" }
  const origins: Record<string, string>[] = [
    {},
    { Origin: "http://foreign.example.test" },
    { ...headers, "Sec-Fetch-Site": "cross-site" }
  ]
  for (const path of [send, verify]) {
    for (const source of origins) {
      const denied = await api.post(path, { headers: source, data })
      expect(denied.status()).toBe(403)
    }
    expect((await post(`${path}?extra`, data)).status()).toBe(404)
    const invalid = await post(path, { ...data, phoneNumber: "not-a-number" })
    expect(invalid.status()).toBe(400)
  }
  const update = await post(verify, { ...data, updatePhoneNumber: true })
  expect(update.status()).toBe(400)
  expect(codes).toStrictEqual([])
  expect(await session()).toBeNull()
})

it("rejects unknown users without signup and expired codes without a session", async ({
  onTestFinished
}) => {
  const { issue, post, session } = await setup(onTestFinished, "existing")
  const unknownCode = await issue(unknown)
  const rejected = await post(verify, {
    phoneNumber: unknown,
    code: unknownCode
  })
  expect(rejected.status()).toBe(400)
  expect(await rejected.json()).toMatchObject({
    code: "PHONE_NUMBER_NOT_EXIST"
  })
  expect(await session()).toBeNull()
  const code = await issue(existing)
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    vi.setSystemTime(Date.now() + 301_000)
    const expired = await post(verify, { phoneNumber: existing, code })
    expect(expired.status()).toBe(400)
    expect(await expired.json()).toMatchObject({ code: "OTP_EXPIRED" })
    expect(await session()).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it("signs the seeded account in after resend; rejects invalid and consumed codes", async ({
  onTestFinished
}) => {
  const { issue, post, session } = await setup(onTestFinished, "existing")
  const previous = await issue(existing)
  const code = await issue(existing)
  const invalid = previous === code ? "invalid" : previous
  expect(
    (await post(verify, { phoneNumber: existing, code: invalid })).status()
  ).toBe(400)
  expect(await session()).toBeNull()
  expect((await post(verify, { phoneNumber: existing, code })).status()).toBe(
    200
  )
  const current = signedIn(await session())
  expect(current.user).toMatchObject({
    email: fixture.email,
    phoneNumber: existing,
    phoneNumberVerified: true
  })
  expect(current.session.userId).toBe(current.user.id)
  expect((await post("/api/auth/sign-out", {})).status()).toBe(200)
  expect((await post(verify, { phoneNumber: existing, code })).status()).toBe(
    400
  )
  expect(await session()).toBeNull()
})

it("creates only with explicit signup and honors verification without sign-in", async ({
  onTestFinished
}) => {
  const { issue, post, session } = await setup(onTestFinished, "signup")
  const code = await issue(unknown)
  const created = await post(verify, {
    phoneNumber: unknown,
    code,
    disableSession: true
  })
  expect(created.status()).toBe(200)
  const result = verifiedWithoutSession(await created.json())
  expect(result.token).toBeNull()
  expect(await session()).toBeNull()
  expect(
    (
      await post(verify, { phoneNumber: unknown, code: await issue(unknown) })
    ).status()
  ).toBe(200)
  const current = signedIn(await session())
  expect(current.user).toMatchObject({
    id: result.user.id,
    phoneNumber: unknown,
    phoneNumberVerified: true
  })
  expect(current.session.userId).toBe(result.user.id)
})
