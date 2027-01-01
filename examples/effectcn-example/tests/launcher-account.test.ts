import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { expect, it } from "vitest"
import { handleFixtureAccountSettings } from "../server/fixture-account-settings.ts"
import { launcherAccount } from "../server/launcher-account.ts"
import { neonOptions } from "../server/neon-auth.ts"

const origin = "http://localhost:3000"
const settings = "/account-settings"

function setup(mode: "launcher" | "fixture" = "launcher") {
  const messages: { to: string; text: string }[] = []
  const auth = betterAuth({
    ...neonOptions({}, (message) => {
      messages.push(message)
      return Promise.resolve()
    }),
    baseURL: origin,
    secret: "synthetic-test-only-1234567890-no-live-data",
    database: memoryAdapter({
      user: [],
      account: [],
      session: [],
      verification: []
    })
  })

  const cookies = new Map<string, string>()
  async function send(path: string, body?: object) {
    const request = new Request(`${origin}/api/auth${path}`, {
      headers: {
        origin,
        cookie: [...cookies.values()].join("; "),
        "content-type": "application/json"
      },
      ...(body && { method: "POST", body: JSON.stringify(body) })
    })
    if (mode === "fixture" && path.startsWith(settings)) {
      return handleFixtureAccountSettings(request, {
        requestOrigin: origin,
        authOrigin: origin,
        target: new URL(request.url).pathname,
        provider: {
          async readSession(headers) {
            const reply = await auth.handler(
              new Request(`${origin}/api/auth/get-session`, { headers })
            )
            const session: unknown = await reply.json()
            return session
          },
          dispatch: auth.handler
        }
      })
    }
    const response = await launcherAccount(request, auth.handler)
    if (path === "/sign-up/email") {
      expect(response).toBeUndefined()
    }
    if (path === "/sign-out") {
      expect(response).toBeDefined()
    }
    const reply = response ?? (await auth.handler(request))
    for (const cookie of reply.headers.getSetCookie()) {
      const pair = cookie.split(";")[0] ?? ""
      cookies.set(pair.slice(0, pair.indexOf("=")), pair)
    }
    return reply
  }

  async function register(name: string) {
    const reply = await send("/sign-up/email", {
      name,
      email: `${name}@example.test`,
      password: "synthetic-password"
    })
    expect(reply.status).toBe(200)
  }

  async function snapshot() {
    const reply = await send(settings)
    expect(reply.status).toBe(200)
    expect(reply.headers.get("cache-control")).toBe("no-store")
    const data: {
      profile: { name: string; email: string }
      sessions: { sessionId: string; active: boolean; name: string }[]
    } = await reply.json()
    expect(JSON.stringify(data)).not.toContain("token")
    return data
  }

  return { send, register, snapshot, messages }
}

it("requires a session and updates only validated profile fields", async () => {
  const { send, register, snapshot } = setup()
  expect((await send(settings)).status).toBe(401)
  await register("alice")
  expect(
    (await send(`${settings}/profile`, { name: "Other", emailVerified: true }))
      .status
  ).toBe(400)
  expect((await snapshot()).profile.name).toBe("alice")
  expect(
    await (
      await send(`${settings}/profile`, {
        name: " Alice ",
        username: "alice123"
      })
    ).json()
  ).toStrictEqual({ confirmed: true })
  expect((await snapshot()).profile).toMatchObject({
    name: "Alice",
    username: "alice123"
  })
})

it("changes the email only after confirming the mailed code", async () => {
  const { send, register, snapshot, messages } = setup()
  await register("alice")
  const newEmail = "new@example.org"
  expect((await send(`${settings}/email/request`, { newEmail })).status).toBe(
    200
  )
  expect(messages).toMatchObject([{ to: newEmail }])
  const otp = messages[0]?.text.match(/\d{6}/u)?.[0]
  expect(otp).toBeDefined()
  expect((await snapshot()).profile.email).toBe("alice@example.test")
  expect(
    (await send(`${settings}/email/confirm`, { newEmail, otp })).status
  ).toBe(200)
  expect((await snapshot()).profile.email).toBe(newEmail)
})

it("keeps the fixture restricted to .test email changes by default", async () => {
  const { send, register, snapshot, messages } = setup("fixture")
  await register("alice")
  const newEmail = "new@example.org"
  expect((await send(`${settings}/email/request`, { newEmail })).status).toBe(
    400
  )
  expect(
    (await send(`${settings}/email/confirm`, { newEmail, otp: "123456" }))
      .status
  ).toBe(400)
  expect(messages).toHaveLength(0)
  expect((await snapshot()).profile.email).toBe("alice@example.test")
  expect(
    (await send(`${settings}/email/request`, { newEmail: "new@example.test" }))
      .status
  ).toBe(200)
  expect(messages).toMatchObject([{ to: "new@example.test" }])
})

it("switches only between remembered sessions and carries revocation and sign-out cookies", async () => {
  const { send, register, snapshot } = setup()
  await register("alice")
  await register("bob")
  const { sessions } = await snapshot()
  expect(sessions).toMatchObject([
    { name: "bob", active: true },
    { name: "alice", active: false }
  ])
  const switchPath = `${settings}/sessions/switch`
  expect((await send(switchPath, { sessionId: "unknown" })).status).toBe(404)
  expect((await snapshot()).sessions).toStrictEqual(sessions)
  expect(
    (await send(switchPath, { sessionId: sessions[1]?.sessionId })).status
  ).toBe(200)
  expect((await snapshot()).profile.name).toBe("alice")
  expect(
    (
      await send(`${settings}/sessions/remove`, {
        sessionId: sessions[0]?.sessionId
      })
    ).status
  ).toBe(200)
  expect((await snapshot()).sessions).toMatchObject([
    { name: "alice", active: true }
  ])
  expect((await send("/sign-out", {})).status).toBe(200)
  expect((await send(settings)).status).toBe(401)
})
