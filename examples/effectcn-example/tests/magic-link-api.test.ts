import { expect, it } from "vitest"
import {
  fixture,
  startExample,
  type StartExampleOptions
} from "../server/example.ts"

const send = "/api/auth/sign-in/magic-link"
const session =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const callbackURL = "/auth/redirect"
const freshEmail = "magic-entry@example.test"

async function setup(
  options?: Omit<
    NonNullable<StartExampleOptions["magicLinkOptions"]>,
    "receive"
  >,
  siblings: Pick<
    StartExampleOptions,
    "emailOtpEntry" | "phoneNumberOptions"
  > = {}
) {
  const messages: { email: string; url: string }[] = []
  const server = await startExample({
    port: 0,
    database: "fixture",
    ...siblings,
    renderAuthDocument: () =>
      Promise.resolve('<html><head></head><main id="app"></main></html>'),
    ...(options && {
      magicLinkOptions: {
        ...options,
        receive(message) {
          messages.push(message)
        }
      }
    })
  })
  const get = (path: string, cookie = "") =>
    fetch(new URL(path, server.origin), {
      redirect: "manual",
      headers: { cookie }
    })
  return {
    ...server,
    messages,
    get,
    post: (email: string, origin = server.origin) =>
      fetch(server.origin + send, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ email, callbackURL })
      }),
    read: async (cookie = ""): Promise<unknown> =>
      (await get(session, cookie)).json()
  }
}

const passwordOnly = [
  "sign-up",
  "forgot-password",
  "reset-password",
  "reset-link-sent"
]

it.each([false, true])(
  "redirects only exact password-only views to canonical sign-in (document host: %s)",
  async (document) => {
    const f = await setup({ emailAndPasswordEnabled: false })
    try {
      for (const segment of passwordOnly) {
        const response = await f.get(
          `/auth/${segment}${document ? "?view=document" : ""}`
        )
        expect(response.status).toBe(303)
        expect(response.headers.get("location")).toBe("/auth/sign-in")
        expect(response.headers.get("cache-control")).toBe("no-store")
      }
      expect((await f.get("/auth/reset-link-sent?unknown=1")).status).toBe(404)
      expect((await f.get("/auth/reset-password/")).status).toBe(404)
    } finally {
      await f.close()
    }
  }
)

it.each([undefined, {}])(
  "preserves password-only HTTP admission without a Magic Link fallback: %j",
  async (options) => {
    const f = await setup(options)
    try {
      for (const segment of passwordOnly)
        expect((await f.get(`/auth/${segment}`)).status).toBe(
          segment === "sign-up" ? 200 : 404
        )
    } finally {
      await f.close()
    }
  }
)

it("preserves Phone and Email OTP destinations and configuration on the shared sign-in fallback", async () => {
  const f = await setup(
    { emailAndPasswordEnabled: false },
    {
      emailOtpEntry: { path: "email-code", receive: () => undefined },
      phoneNumberOptions: { path: "phone-code", capture: () => undefined }
    }
  )
  try {
    for (const path of ["email-code", "phone-code"])
      expect((await f.get(`/auth/${path}`)).status).toBe(200)
    const redirect = await f.get("/auth/reset-link-sent")
    expect(redirect.headers.get("location")).toBe("/auth/sign-in")
    const html = await (await f.get("/auth/sign-in")).text()
    for (const attr of [
      "data-phone-number-plugin",
      "data-email-otp-options",
      "data-magic-link-options"
    ])
      expect(html).toContain(attr)
  } finally {
    await f.close()
  }
})

it.each([fixture.email, freshEmail])(
  "only the delivered one-time link creates a matching session: %s",
  async (email) => {
    const f = await setup({})
    try {
      const sent = await f.post(email)
      expect(sent.status).toBe(200)
      expect(await sent.json()).toStrictEqual({ status: true })
      expect(sent.headers.has("set-cookie")).toBe(false)
      expect(await f.read()).toBeNull()
      const message = f.messages.at(0)
      if (
        !message ||
        message.email !== email ||
        new URL(message.url).origin !== f.origin
      )
        throw new Error("Expected one local delivery to the requester")
      const response = await f.get(message.url)
      expect(response.status).toBe(302)
      expect(response.headers.get("location")).toBe(f.origin + callbackURL)
      const cookie = response.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ")
      const owner = await f.read(cookie)
      if (
        typeof owner !== "object" ||
        !owner ||
        !("user" in owner) ||
        !("session" in owner)
      )
        throw new Error("Missing session")
      const { user, session: active } = owner
      expect(
        typeof user === "object" &&
          user &&
          "email" in user &&
          user.email === email &&
          "emailVerified" in user &&
          user.emailVerified === true &&
          "id" in user &&
          typeof active === "object" &&
          active &&
          "userId" in active &&
          user.id === active.userId
      ).toBe(true)
      const replay = await f.get(message.url)
      expect(replay.headers.has("set-cookie")).toBe(false)
      expect(replay.headers.get("location")).toBe(
        `${f.origin}${callbackURL}?error=INVALID_TOKEN`
      )
    } finally {
      await f.close()
    }
  }
)

it("rejects non-fixture recipients and foreign requests; preserves provider signup policy", async () => {
  const f = await setup({ disableSignUp: true })
  try {
    expect((await f.post("other@example.org")).status).toBe(400)
    expect((await f.post(freshEmail, "https://example.org")).status).toBe(403)
    expect(f.messages).toHaveLength(0)
    expect((await f.post(freshEmail)).ok).toBe(true)
    const message = f.messages[0]
    if (!message) throw new Error("Expected a private delivery")
    const response = await f.get(message.url)
    expect(
      Object.is(
        response.headers.get("location"),
        `${f.origin}${callbackURL}?error=new_user_signup_disabled`
      )
    ).toBe(true)
    expect(response.headers.has("set-cookie")).toBe(false)
    expect(await f.read()).toBeNull()
  } finally {
    await f.close()
  }
})

it.each([
  { path: "sign-in" },
  { sentPath: "accept-invitation" },
  { path: "reset-link-sent" },
  { path: "same", sentPath: "same" }
])("rejects colliding view paths: %j", async (options) => {
  await expect(setup(options).then((f) => f.close())).rejects.toThrow(
    "Invalid magic link view path"
  )
})

it.each([
  { database: "neon" as const },
  { database: "fixture" as const, publicOrigin: "https://example.test" }
])("requires direct disposable SQLite: %j", async (placement) => {
  await expect(
    startExample({
      port: 0,
      ...placement,
      magicLinkOptions: { receive: () => undefined }
    }).then((f) => f.close())
  ).rejects.toThrow(
    "Magic Link requires a direct disposable fixture and a private receiver."
  )
})

it("keeps the provider's five requests per minute limit local to the fixture", async () => {
  const f = await setup({})
  try {
    for (let i = 0; i < 5; i++)
      expect((await f.post(freshEmail)).status).toBe(200)
    expect((await f.post(freshEmail)).status).toBe(429)
    expect(f.messages).toHaveLength(5)
    expect(await f.read()).toBeNull()
  } finally {
    await f.close()
  }
})

it.each([
  undefined,
  {},
  {
    path: "mail-entry",
    sentPath: "check-mail",
    emailAndPasswordEnabled: false,
    localization: { sendMagicLink: "Send a sign-in link" }
  }
])(
  "admits only configured routes and serializes only public settings: %j",
  async (options) => {
    const f = await setup(options)
    try {
      const config = options && {
        path: "magic-link",
        sentPath: "magic-link-sent",
        emailAndPasswordEnabled: true,
        ...options
      }
      for (const path of [
        "magic-link",
        "magic-link-sent",
        "mail-entry",
        "check-mail"
      ]) {
        const page = await f.get(`/auth/${path}`)
        const enabled = config && [config.path, config.sentPath].includes(path)
        expect(page.status).toBe(enabled ? 200 : 404)
        expect((await page.text()).includes("data-magic-link-options=")).toBe(
          Boolean(enabled)
        )
      }
      const html = await (await f.get("/auth/sign-in")).text()
      const marker = /data-magic-link-options='([^']+)'/u.exec(html)?.[1]
      expect(marker && JSON.parse(marker)).toStrictEqual(config)
      const disabledStatuses = options
        ? []
        : [
            (await f.post(freshEmail)).status,
            (await f.get("/api/auth/magic-link/verify")).status
          ]
      expect(disabledStatuses).toStrictEqual(options ? [] : [404, 404])
      const login = await fetch(`${f.origin}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { origin: f.origin, "content-type": "application/json" },
        body: JSON.stringify({
          email: fixture.email,
          password: fixture.password
        })
      })
      expect(login.ok).toBe(config?.emailAndPasswordEnabled !== false)
    } finally {
      await f.close()
    }
  }
)
