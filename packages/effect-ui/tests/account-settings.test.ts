import { Effect, Redacted } from "effect"
import { expect, test, vi } from "vitest"
import {
  ConfirmAccountEmailChange,
  ReadAccountSettings,
  RemoveAccountSession,
  RequestAccountEmailChange,
  SwitchAccountSession,
  UpdateAccountProfile,
  accountSettingsLayer
} from "../src"

const profile = {
  name: "Synthetic account",
  email: "synthetic@example.test",
  username: "synthetic.account",
  image: null,
  emailVerified: false
}
const sessions = [
  {
    sessionId: "synthetic-session",
    name: profile.name,
    email: profile.email,
    image: null,
    active: true
  }
]

test("only projects the provider's display username after opt-in", async () => {
  const providerProfile = { ...profile, displayUsername: "FixtureDisplay" }
  const send = () =>
    Promise.resolve(Response.json({ profile: providerProfile, sessions }))
  for (const optIn of [false, true]) {
    const layer = optIn
      ? accountSettingsLayer(send, { displayUsername: true })
      : accountSettingsLayer(send)
    const result = await Effect.runPromise(
      ReadAccountSettings.make().effect.pipe(Effect.provide(layer))
    )
    expect(result).toStrictEqual({
      _tag: "Loaded",
      profile: optIn ? providerProfile : profile,
      sessions
    })
  }
})

test("account commands use the private same-origin fixture API and project only display data", async () => {
  const requests: {
    path: string
    method: string | undefined
    body: unknown
  }[] = []
  const send = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    (path, init) => {
      expect(init.credentials).toBe("same-origin")
      expect(init.redirect).toBe("error")
      expect(init.cache).toBe("no-store")
      expect(init.signal).toBeInstanceOf(AbortSignal)
      requests.push({
        path,
        method: init.method,
        body: typeof init.body === "string" ? JSON.parse(init.body) : null
      })
      return Promise.resolve(
        init.method === "GET"
          ? Response.json({
              profile: { ...profile, token: "private" },
              sessions: [{ ...sessions[0], token: "private" }]
            })
          : Response.json({ confirmed: true })
      )
    }
  )
  const layer = accountSettingsLayer(send)
  const state = await Effect.runPromise(
    ReadAccountSettings.make().effect.pipe(Effect.provide(layer))
  )
  expect(state).toStrictEqual({ _tag: "Loaded", profile, sessions })

  const newEmail = "changed@example.test"
  const sessionId = "synthetic-session"
  const actions = [
    UpdateAccountProfile.make({ name: "Updated", image: null }).effect,
    RequestAccountEmailChange.make({ newEmail }).effect,
    ConfirmAccountEmailChange.make({ newEmail, code: Redacted.make("123456") })
      .effect,
    SwitchAccountSession.make({ sessionId }).effect,
    RemoveAccountSession.make({ sessionId }).effect
  ]
  expect(
    await Effect.runPromise(Effect.all(actions).pipe(Effect.provide(layer)))
  ).toStrictEqual([
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed"
  ])
  const base = "/api/auth/account-settings"
  expect(requests).toStrictEqual([
    { path: base, method: "GET", body: null },
    {
      path: `${base}/profile`,
      method: "POST",
      body: { name: "Updated", image: null }
    },
    { path: `${base}/email/request`, method: "POST", body: { newEmail } },
    {
      path: `${base}/email/confirm`,
      method: "POST",
      body: { newEmail, otp: "123456" }
    },
    { path: `${base}/sessions/switch`, method: "POST", body: { sessionId } },
    { path: `${base}/sessions/remove`, method: "POST", body: { sessionId } }
  ])
})

test.each([
  [401, { error: "Account settings request not confirmed" }, "SignedOut"],
  [403, { error: "Access denied" }, "Unavailable"],
  [200, { profile, sessions: [] }, "Unavailable"],
  [
    200,
    { profile, sessions: [{ ...sessions[0], active: false }] },
    "Unavailable"
  ],
  [
    200,
    {
      profile,
      sessions: [
        { ...sessions[0], active: true },
        { ...sessions[0], active: true }
      ]
    },
    "Unavailable"
  ],
  [
    200,
    { profile: { ...profile, emailVerified: "false" }, sessions },
    "Unavailable"
  ],
  [
    200,
    {
      profile,
      sessions: [
        { ...sessions[0], image: "https://foreign.example.test/image" }
      ]
    },
    "Unavailable"
  ]
] as const)(
  "failed or malformed read (%s) does not produce an account: %#",
  async (status, body, tag) => {
    const layer = accountSettingsLayer(() =>
      Promise.resolve(Response.json(body, { status }))
    )
    const state = await Effect.runPromise(
      ReadAccountSettings.make().effect.pipe(Effect.provide(layer))
    )
    expect(state).toStrictEqual({ _tag: tag })
  }
)

test.each([
  [200, { confirmed: false }],
  [200, { confirmed: "true" }],
  [403, { confirmed: true }]
] as const)(
  "mutations require a successful explicit acknowledgement: %#",
  async (status, body) => {
    const send = vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(Response.json(body, { status }))
    )
    const outcome = await Effect.runPromise(
      RemoveAccountSession.make({ sessionId: "fixture-session" }).effect.pipe(
        Effect.provide(accountSettingsLayer(send))
      )
    )
    expect(outcome).toBe("unconfirmed")
    expect(send).toHaveBeenCalledTimes(1)
  }
)
