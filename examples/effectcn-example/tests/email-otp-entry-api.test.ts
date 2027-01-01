import { Schema } from "effect"
import { request } from "playwright"
import { expect, it, vi } from "vitest"
import {
  fixture,
  startExample,
  type StartExampleOptions
} from "../server/example.ts"

const send = "/api/auth/email-otp/send-verification-otp"
const login = "/api/auth/sign-in/email-otp"
const verify = "/api/auth/email-otp/verify-email"
const session =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const email = "entry@example.test"
type Options = {
  path?: string
  otpLength?: number
  signIn?: boolean
  passwordReset?: boolean
  emailAndPasswordEnabled?: boolean
  disableSignUp?: boolean
  requireEmailVerification?: boolean
  overrideDefaultEmailVerification?: boolean
  sendVerificationOnSignUp?: boolean
}

const ownerSchema = Schema.Struct({
  user: Schema.Struct({
    id: Schema.String,
    email: Schema.String,
    emailVerified: Schema.Boolean
  }),
  session: Schema.Struct({ userId: Schema.String })
})

async function setup(
  options?: Options,
  features: Partial<StartExampleOptions> = {}
) {
  const deliveries: { email: string; type: string; otp: string }[] = []
  const server = await startExample({
    port: 0,
    database: "fixture",
    ...features,
    ...(options && {
      emailOtpEntry: {
        ...options,
        receive(message: (typeof deliveries)[number]) {
          deliveries.push(message)
        }
      }
    })
  })
  const caller = await request.newContext({
    baseURL: server.origin,
    extraHTTPHeaders: { Origin: server.origin }
  })
  return {
    origin: server.origin,
    deliveries,
    caller,
    async freshOwner() {
      const body: unknown = await (await caller.get(session)).json()
      if (!Schema.is(ownerSchema)(body))
        throw new Error("Expected a fresh owner session")
      return body
    },
    post: (path: string, data: object) => caller.post(path, { data }),
    async close() {
      await caller.dispose()
      await server.close()
    }
  }
}

const render = () =>
  Promise.resolve(
    '<html><head></head><body><main id="app"></main></body></html>'
  )
const defaultDocument = {
  path: "email-otp",
  signIn: true,
  emailAndPasswordEnabled: true,
  disableSignUp: true,
  otpLength: 6,
  emailVerification: false,
  passwordReset: false,
  changeEmail: false,
  verifyCurrentEmail: false
}

it.each([undefined, {}, { signIn: false }, { path: "inbox-code" }])(
  "admits only the exact configured sign-in path: %j",
  async (options) => {
    const f = await setup(options, { renderAuthDocument: render })
    try {
      const href = `/auth/${options?.path ?? "email-otp"}`
      const enabled = !!options && options.signIn !== false
      const page = await f.caller.get(href)
      expect(page.status()).toBe(enabled ? 200 : 404)
      const marker = /data-email-otp-options='([^']+)'/u.exec(
        await (await f.caller.get("/auth/sign-in")).text()
      )?.[1]
      expect(marker && JSON.parse(marker)).toStrictEqual(
        options && { ...defaultDocument, ...options }
      )
      expect((await page.text()).includes("data-email-otp-options=")).toBe(
        enabled
      )
      for (const suffix of ["/", "?email-otp=true", "/extra"])
        expect((await f.caller.get(href + suffix)).status()).toBe(404)
      const defaultRoute = options?.path
        ? await f.caller.get("/auth/email-otp")
        : undefined
      expect(defaultRoute?.status()).toBe(options?.path ? 404 : undefined)
      const disabledLogin = enabled
        ? undefined
        : await f.post(login, { email, otp: "000000" })
      expect(disabledLogin?.status()).toBe(enabled ? undefined : 404)
    } finally {
      await f.close()
    }
  }
)

it.each([
  "sign-in",
  "verify-email-link",
  "forgot-password",
  "accept-invitation",
  "phone-code",
  "challenge",
  "code/extra",
  "code?",
  "a".repeat(65)
])("rejects reserved or colliding email path %s", async (path) => {
  await expect(
    setup(
      { path },
      {
        phoneNumberOptions: { path: "phone-code", capture: () => undefined },
        twoFactorViewPath: "challenge"
      }
    ).then(async (f) => f.close())
  ).rejects.toThrow("Invalid email OTP view path")
})

it("keeps passwordless entry available when password authentication is disabled and marks refreshed settings", async () => {
  const f = await setup(
    { emailAndPasswordEnabled: false },
    {
      renderAuthDocument: render,
      renderAccountDocument: render,
      renderSecurityDocument: render,
      enableAccountSettings: true,
      enableSecuritySettings: true,
      verifyCurrentEmail: true
    }
  )
  try {
    expect(
      (
        await f.post("/api/auth/sign-in/email", {
          email: fixture.email,
          password: fixture.password
        })
      ).ok()
    ).toBe(false)
    expect(
      (await f.post(send, { email: fixture.email, type: "sign-in" })).ok()
    ).toBe(true)
    expect(
      (
        await f.post(login, {
          email: fixture.email,
          otp: f.deliveries.at(-1)?.otp
        })
      ).ok()
    ).toBe(true)
    for (const path of [
      "/auth/sign-in",
      "/auth/sign-up",
      "/settings/account",
      "/settings/security"
    ]) {
      const page = await f.caller.get(path)
      expect(page.status()).toBe(200)
      const marker = /data-email-otp-options='([^']+)'/u.exec(
        await page.text()
      )?.[1]
      expect(marker && JSON.parse(marker)).toStrictEqual({
        ...defaultDocument,
        emailAndPasswordEnabled: false,
        changeEmail: true,
        verifyCurrentEmail: true
      })
    }
  } finally {
    await f.close()
  }
})

it.each([0, 2.5, 17])(
  "rejects invalid OTP length %s before listening",
  async (otpLength) => {
    await expect(setup({ otpLength }).then((f) => f.close())).rejects.toThrow(
      "Invalid email OTP length"
    )
  }
)

it.each([1, 8, 16])(
  "issues and consumes %i digits with the same document configuration",
  async (otpLength) => {
    const f = await setup({ otpLength }, { renderAuthDocument: render })
    try {
      expect(await (await f.caller.get("/auth/email-otp")).text()).toContain(
        `"otpLength":${otpLength}`
      )
      expect(
        (await f.post(send, { email: fixture.email, type: "sign-in" })).ok()
      ).toBe(true)
      const otp = f.deliveries.at(-1)?.otp
      expect(otp?.length).toBe(otpLength)
      expect((await f.post(login, { email: fixture.email, otp })).ok()).toBe(
        true
      )
      expect((await f.freshOwner()).user.email).toBe(fixture.email)
    } finally {
      await f.close()
    }
  }
)

it.each([false, true])(
  "only enrolls a first password for the current OTP owner under explicit opt-in (%s)",
  async (enabled) => {
    let code = ""
    const f = await setup(
      { disableSignUp: false, passwordReset: enabled },
      {
        enableSecuritySettings: true,
        capturePasswordRecoveryOtp(value) {
          code = value
        }
      }
    )
    const guest = await request.newContext({
      baseURL: f.origin,
      extraHTTPHeaders: { Origin: f.origin }
    })
    const start = "/api/auth/security-settings/password/recovery"
    const finish = "/api/auth/security-settings/password/setup"
    const newPassword = "synthetic-first-password"
    try {
      expect((await f.post(send, { email, type: "sign-in" })).ok()).toBe(true)
      const signInOtp = f.deliveries.at(-1)?.otp
      expect((await f.post(login, { email, otp: signInOtp })).ok()).toBe(true)
      const owner = (await f.freshOwner()).user.id
      const sent = await f.post(start, { method: "otp" })
      expect(sent.ok()).toBe(enabled)
      const pages = ["/auth/forgot-password", "/auth/reset-password"]
      for (const page of pages)
        expect((await guest.get(page)).status()).toBe(enabled ? 200 : 404)
      expect(code).toHaveLength(enabled ? 6 : 0)
      const disabledFinish = enabled
        ? undefined
        : await f.post(finish, { otp: "000000", newPassword })
      expect(disabledFinish?.ok()).toBe(enabled ? undefined : false)
      if (!enabled) return
      for (const page of pages) {
        expect((await guest.get(`${page}?enabled=true`)).status()).toBe(404)
      }
      const body = { otp: code, newPassword }
      expect((await guest.post(finish, { data: body })).status()).toBe(401)
      expect(
        (
          await guest.post("/api/auth/email-otp/reset-password", {
            data: { email, otp: code, password: newPassword }
          })
        ).ok()
      ).toBe(false)
      const other = "other-setup@example.test"
      await guest.post(send, { data: { email: other, type: "sign-in" } })
      expect(
        (
          await guest.post(login, {
            data: { email: other, otp: f.deliveries.at(-1)?.otp }
          })
        ).ok()
      ).toBe(true)
      expect((await guest.post(finish, { data: body })).ok()).toBe(false)
      expect(
        (
          await f.post(finish, {
            otp: code === "000000" ? "111111" : "000000",
            newPassword
          })
        ).ok()
      ).toBe(false)
      expect((await f.post(finish, body)).ok()).toBe(true)
      expect((await f.post(finish, body)).ok()).toBe(false)
      expect(
        (
          await f.post("/api/auth/sign-in/email", {
            email,
            password: newPassword
          })
        ).ok()
      ).toBe(true)
      expect((await f.freshOwner()).user.id).toBe(owner)
      expect((await f.post(finish, body)).ok()).toBe(false)
    } finally {
      await guest.dispose()
      await f.close()
    }
  }
)

it.each([
  [true, false],
  [true, true],
  [false, false]
])(
  "gates email/password signup independently of sender override %s and signup delivery %s",
  async (override, automatic) => {
    const f = await setup(
      {
        requireEmailVerification: true,
        overrideDefaultEmailVerification: override,
        sendVerificationOnSignUp: automatic
      },
      { usernameOptions: false, renderAuthDocument: render }
    )
    try {
      const registration = {
        email,
        name: "Disposable applicant",
        password: "synthetic-gated-password"
      }
      const deliveries = () =>
        f.deliveries.filter(
          (message) =>
            message.email === email && message.type === "email-verification"
        )
      const tokenless = Schema.is(
        Schema.Struct({
          token: Schema.Null,
          user: Schema.Struct({
            email: Schema.Literal(email),
            emailVerified: Schema.Literal(false),
            id: Schema.NonEmptyString
          })
        })
      )
      const publicUserFields: string[][] = []
      for (const password of [
        registration.password,
        "synthetic-duplicate-password"
      ]) {
        const response = await f.post("/api/auth/sign-up/email", {
          ...registration,
          password
        })
        expect(response.status()).toBe(200)
        const reply: unknown = await response.json()
        if (!tokenless(reply))
          throw new Error("Expected a generic tokenless signup response")
        expect(Object.keys(reply).sort()).toStrictEqual(["token", "user"])
        publicUserFields.push(Object.keys(reply.user).sort())
        expect(Object.is(response.headers()["set-cookie"], undefined)).toBe(
          true
        )
        expect(await (await f.caller.get(session)).json()).toBeNull()
      }
      expect(publicUserFields[1]).toStrictEqual(publicUserFields[0])
      const marker = /data-email-otp-options='([^']+)'/u.exec(
        await (await f.caller.get("/auth/sign-up")).text()
      )?.[1]
      expect(marker && JSON.parse(marker)).toStrictEqual({
        ...defaultDocument,
        emailVerification: override,
        requireEmailVerification: true
      })
      expect(
        (await f.post("/api/auth/sign-in/email", registration)).status()
      ).toBe(403)
      expect(deliveries()).toHaveLength(automatic ? 1 : 0)
      const manual = automatic
        ? undefined
        : await f.post(send, { email, type: "email-verification" })
      expect(manual?.status()).toBe(automatic ? undefined : 200)
      expect(deliveries()).toHaveLength(1)
      expect(
        (await f.post(verify, { email, otp: deliveries()[0]?.otp })).status()
      ).toBe(200)
      expect(await (await f.caller.get(session)).json()).toBeNull()
      expect(
        (
          await f.post("/api/auth/sign-in/email", {
            email,
            password: "synthetic-duplicate-password"
          })
        ).ok()
      ).toBe(false)
      expect(
        (await f.post("/api/auth/sign-in/email", registration)).status()
      ).toBe(200)
      const fresh = await f.freshOwner()
      expect(fresh.user.email).toBe(email)
      expect(fresh.user.emailVerified).toBe(true)
      expect(fresh.user.id).toBe(fresh.session.userId)
    } finally {
      await f.close()
    }
  }
)

it("retains password signup auto-login and the unmodified marker without the gate", async () => {
  const f = await setup(
    { overrideDefaultEmailVerification: true },
    { usernameOptions: false, renderAuthDocument: render }
  )
  try {
    expect(
      (
        await f.post("/api/auth/sign-up/email", {
          email,
          name: "Disposable applicant",
          password: "synthetic-gated-password"
        })
      ).status()
    ).toBe(200)
    expect((await f.freshOwner()).user.email).toBe(email)
    expect(await (await f.caller.get("/auth/sign-up")).text()).not.toContain(
      "requireEmailVerification"
    )
  } finally {
    await f.close()
  }
})

it("does not expose passwordless login by default", async () => {
  const f = await setup()
  try {
    expect((await f.post(login, { email, otp: "000000" })).status()).toBe(404)
  } finally {
    await f.close()
  }
})

it("acknowledges unknown recipients without signing up and signs in only the fresh matching owner", async () => {
  const f = await setup({})
  try {
    expect(
      await (await f.post(send, { email, type: "sign-in" })).json()
    ).toStrictEqual({ success: true })
    expect(f.deliveries).toHaveLength(0)
    expect((await f.post(login, { email, otp: "000000" })).ok()).toBe(false)
    const owner = fixture.email
    expect(
      (
        await f.caller.post(send, {
          headers: { Origin: "https://elsewhere.example" },
          data: { email: owner, type: "sign-in" }
        })
      ).status()
    ).toBe(403)
    expect((await f.post(send, { email: owner, type: "sign-in" })).ok()).toBe(
      true
    )
    const otp = f.deliveries.at(-1)?.otp
    expect(typeof otp).toBe("string")
    expect(
      (
        await f.post(login, {
          email: owner,
          otp: otp === "000000" ? "111111" : "000000"
        })
      ).ok()
    ).toBe(false)
    expect((await f.post(login, { email, otp })).ok()).toBe(false)
    expect(await (await f.caller.get(session)).json()).toBeNull()
    expect((await f.post(login, { email: owner, otp })).ok()).toBe(true)
    const fresh = await f.freshOwner()
    expect(fresh.user.email).toBe(owner)
    expect(fresh.session.userId).toBe(fresh.user.id)
    expect((await f.post("/api/auth/sign-out", {})).ok()).toBe(true)
    expect((await f.post(login, { email: owner, otp })).ok()).toBe(false)
    expect(await (await f.caller.get(session)).json()).toBeNull()
  } finally {
    await f.close()
  }
})

it("enables OTP signup independently and rejects an expired code", async () => {
  const f = await setup({ disableSignUp: false })
  try {
    vi.useFakeTimers({ toFake: ["Date"] })
    expect((await f.post(send, { email, type: "sign-in" })).ok()).toBe(true)
    const otp = f.deliveries.at(-1)?.otp
    expect(typeof otp).toBe("string")
    vi.setSystemTime(Date.now() + 301_000)
    expect((await f.post(login, { email, otp })).ok()).toBe(false)
    expect(await (await f.caller.get(session)).json()).toBeNull()
    expect((await f.post(send, { email, type: "sign-in" })).ok()).toBe(true)
    expect(
      (await f.post(login, { email, otp: f.deliveries.at(-1)?.otp })).ok()
    ).toBe(true)
    const fresh = await f.freshOwner()
    expect(fresh.user.email).toBe(email)
    expect(fresh.user.emailVerified).toBe(true)
    expect(fresh.user.id).toBe(fresh.session.userId)
  } finally {
    vi.useRealTimers()
    await f.close()
  }
})

it.each([
  [true, false],
  [true, true],
  [false, true]
])(
  "verification sender override %s and signup trigger %s are independent",
  async (override, trigger) => {
    const f = await setup({
      overrideDefaultEmailVerification: override,
      sendVerificationOnSignUp: trigger
    })
    try {
      expect(
        (
          await f.post("/api/auth/sign-up/email", {
            email,
            name: "Entry",
            username: "entry.user",
            password: "synthetic-entry-password"
          })
        ).ok()
      ).toBe(true)
      const sent = f.deliveries.filter(
        (m) => m.email === email && m.type === "email-verification"
      )
      expect(sent).toHaveLength(trigger ? 1 : 0)
      await f.post("/api/auth/sign-out", {})
      const manual = trigger
        ? undefined
        : await f.post(send, { email, type: "email-verification" })
      expect(manual?.ok()).toBe(trigger ? undefined : true)
      const otp = f.deliveries.at(-1)?.otp
      expect(typeof otp).toBe("string")
      expect((await f.post(login, { email, otp })).ok()).toBe(false)
      expect((await f.post(verify, { email, otp })).ok()).toBe(true)
      expect(await (await f.caller.get(session)).json()).toBeNull()
      expect(
        (
          await f.post("/api/auth/sign-in/email", {
            email,
            password: "synthetic-entry-password"
          })
        ).ok()
      ).toBe(true)
      expect((await f.freshOwner()).user.emailVerified).toBe(true)
    } finally {
      await f.close()
    }
  }
)
