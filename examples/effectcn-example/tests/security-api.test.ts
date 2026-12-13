import { expect, test, vi } from "vitest"

import { fixture, startExample } from "../server/example.ts"

const api = "/api/auth/security-settings"
const denied = { confirmed: false }
const confirmed = { confirmed: true }

function browser(origin: string) {
  const cookies = new Map<string, string>()
  return async (
    path: string,
    options: { body?: object; origin?: string; userAgent?: string } = {}
  ) => {
    const headers = new Headers({ Cookie: [...cookies.values()].join("; ") })
    if (options.body) headers.set("Content-Type", "application/json")
    if (options.body || options.origin) {
      headers.set("Origin", options.origin ?? origin)
    }
    if (options.userAgent) headers.set("User-Agent", options.userAgent)
    const response = await fetch(`${origin}${path}`, {
      method: options.body ? "POST" : "GET",
      ...(options.body && { body: JSON.stringify(options.body) }),
      headers,
      redirect: "manual"
    })
    for (const cookie of response.headers.getSetCookie()) {
      const value = cookie.split(";", 1)[0]
      const key = value?.split("=", 1)[0]
      if (key && value) cookies.set(key, value)
    }
    return response
  }
}

type Browser = ReturnType<typeof browser>

async function expectJson(response: Response, status: number, body: object) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(await response.json()).toStrictEqual(body)
}

async function read(call: Browser) {
  const response = await call(api)
  expect(response.status).toBe(200)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  const raw: unknown = await response.json()
  expect(raw).toStrictEqual({
    canChangePassword: true,
    sessions: expect.anything(),
    linkedAccounts: [
      {
        accountId: expect.any(String),
        providerId: "credential",
        canUnlink: false
      }
    ],
    linkableProviders: []
  })
  const state = raw as {
    sessions: { sessionId: string; userAgent: string; current: boolean }[]
    linkedAccounts: { accountId: string }[]
  }
  for (const session of state.sessions) {
    expect(session).toStrictEqual({
      sessionId: expect.any(String),
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/u),
      expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/u),
      userAgent: expect.any(String),
      current: expect.any(Boolean)
    })
  }
  expect(
    state.sessions.filter((row: { current: boolean }) => row.current)
  ).toHaveLength(1)
  return state
}

const passwordBody = {
  currentPassword: fixture.password,
  newPassword: "replacement-synthetic-password"
}

const operations = [
  ["/password", passwordBody],
  ["/sessions/revoke", { sessionId: "synthetic-session-id" }],
  ["/sessions/revoke-others", {}],
  ["/sessions/revoke-all", {}],
  ["/password/recovery", { method: "otp" }],
  ["/accounts/link", { providerId: "unconfigured" }],
  ["/accounts/unlink", { accountId: "synthetic-account-id" }]
] as const

async function signIn(call: Browser, userAgent = "fixture-device") {
  const response = await call("/api/auth/sign-in/email", {
    body: fixture,
    userAgent
  })
  expect(response.status).toBe(200)
}

test("Security fixture routes require opt-in, same-origin requests, and a live session", async () => {
  const off = await startExample({ port: 0, database: "fixture" })
  try {
    expect((await browser(off.origin)(api)).status).toBe(404)
    expect((await browser(off.origin)("/settings/security")).status).toBe(404)
  } finally {
    await off.close()
  }
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    renderSecurityDocument: () => Promise.resolve('<main id="app"></main>')
  })
  try {
    const call = browser(example.origin)
    const guest = await call("/settings/security")
    expect(guest.status).toBe(303)
    expect(guest.headers.get("Location")).toBe("/auth/sign-in")
    expect(guest.headers.get("Cache-Control")).toBe("no-store")
    await expectJson(await call(api), 401, denied)
    for (const [path, body] of operations) {
      await expectJson(await call(`${api}${path}`, { body }), 401, denied)
    }
    await signIn(call)
    const before = await read(call)
    await expectJson(await call(`${api}/accounts`), 200, {
      email: fixture.email,
      canChangePassword: true,
      linkedAccounts: before.linkedAccounts,
      linkableProviders: []
    })
    await expectJson(await call(`${api}/sessions`), 200, {
      sessions: before.sessions
    })
    const html = await call("/settings/security")
    expect(html.status).toBe(200)
    expect(html.headers.get("Cache-Control")).toBe("no-store")
    const document = await html.text()
    expect(document).toContain('data-security-settings="true"')
    const profile = encodeURIComponent(
      JSON.stringify({ name: fixture.name, email: fixture.email })
    )
    expect(document).toContain(`data-account-profile="${profile}"`)
    await expectJson(
      await call(api, { origin: "http://foreign.example.test" }),
      403,
      denied
    )
    for (const [path, body] of operations) {
      await expectJson(
        await call(`${api}${path}`, {
          body,
          origin: "http://foreign.example.test"
        }),
        403,
        denied
      )
    }
    await expectJson(
      await call(`${api}/password/recovery`, { body: { method: "otp" } }),
      503,
      { confirmed: false, reason: "unavailable" }
    )
    expect(await read(call)).toStrictEqual(before)
  } finally {
    await example.close()
  }
})

test("a stale session can read account metadata but must reauthenticate to list sessions", async () => {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true
  })
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    const call = browser(example.origin)
    await signIn(call)
    const before = await read(call)
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000)
    const sessions = await call(`${api}/sessions`)
    expect(sessions.headers.has("WWW-Authenticate")).toBe(false)
    await expectJson(sessions, 403, {
      confirmed: false,
      reason: "reauthentication-required"
    })
    await expectJson(await call(api), 403, {
      confirmed: false,
      reason: "reauthentication-required"
    })
    await expectJson(await call(`${api}/accounts`), 200, {
      email: fixture.email,
      canChangePassword: true,
      linkedAccounts: before.linkedAccounts,
      linkableProviders: []
    })
  } finally {
    vi.useRealTimers()
    await example.close()
  }
})

test("configured recovery requests use the session owner and keep delivery private", async () => {
  const captures = { otp: 0, link: 0 }
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    capturePasswordRecoveryOtp: () => {
      captures.otp += 1
    },
    capturePasswordRecoveryLink: () => {
      captures.link += 1
    }
  })
  try {
    const call = browser(example.origin)
    const recovery = `${api}/password/recovery`
    await signIn(call)
    const before = await read(call)
    await expectJson(
      await call(recovery, {
        body: { method: "otp", email: "unrelated@example.test" }
      }),
      400,
      denied
    )
    expect(captures).toStrictEqual({ otp: 0, link: 0 })
    await expectJson(
      await call(recovery, { body: { method: "otp" } }),
      200,
      confirmed
    )
    expect(captures).toStrictEqual({ otp: 1, link: 0 })
    await expectJson(
      await call(recovery, { body: { method: "link" } }),
      200,
      confirmed
    )
    expect(captures).toStrictEqual({ otp: 1, link: 1 })
    expect(await read(call)).toStrictEqual(before)
  } finally {
    await example.close()
  }
})

test("provider acknowledgement is not confirmed when private recovery delivery fails", async () => {
  let attempts = 0
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    capturePasswordRecoveryOtp: () => {
      attempts += 1
      throw new Error("Synthetic capture failure")
    }
  })
  try {
    const call = browser(example.origin)
    await signIn(call)
    const before = await read(call)
    await expectJson(
      await call(`${api}/password/recovery`, { body: { method: "otp" } }),
      503,
      {
        confirmed: false,
        reason: "unavailable"
      }
    )
    expect(attempts).toBe(1)
    expect(await read(call)).toStrictEqual(before)
  } finally {
    await example.close()
  }
})

test("Security document rendering errors return a private empty response", async () => {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    renderSecurityDocument: () =>
      Promise.reject(new Error("Synthetic renderer failure"))
  })
  try {
    const call = browser(example.origin)
    await signIn(call)
    const response = await call("/settings/security")
    expect(response.status).toBe(503)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(await response.text()).toBe("")
  } finally {
    await example.close()
  }
})

test("Security operations affect only the signed-in user and confirm actual changes", async () => {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true,
    enableSecuritySettings: true
  })
  try {
    const call = browser(example.origin)
    const device = browser(example.origin)
    const third = browser(example.origin)
    const otherUser = browser(example.origin)
    const outsider = {
      name: "Other fixture user",
      email: "security-isolation@example.test",
      username: "security.isolation",
      password: "other-synthetic-password"
    }
    // The same browser also has an Account multi-session cookie for another user.
    expect(
      (await call("/api/auth/sign-up/email", { body: outsider })).status
    ).toBe(200)
    expect(
      (await otherUser("/api/auth/sign-in/email", { body: outsider })).status
    ).toBe(200)
    await signIn(call, "fixture-current")
    await signIn(device, "fixture-second")
    await signIn(third, "fixture-third")
    const foreign = await read(otherUser)
    const before = await read(call)
    expect(before.sessions.map((row) => row.userAgent).sort()).toStrictEqual([
      "",
      "fixture-current",
      "fixture-second",
      "fixture-third"
    ])
    const revoke = `${api}/sessions/revoke`
    const accountId = before.linkedAccounts[0]?.accountId
    await expectJson(
      await call(revoke, {
        body: { sessionId: foreign.sessions[0]?.sessionId }
      }),
      404,
      denied
    )
    await expectJson(
      await call(revoke, {
        body: {
          sessionId: before.sessions.find((row) => row.current)?.sessionId
        }
      }),
      409,
      denied
    )
    await expectJson(
      await call(`${api}/accounts/link`, {
        body: { providerId: "unconfigured" }
      }),
      409,
      { confirmed: false, reason: "unavailable" }
    )
    await expectJson(
      await call(`${api}/accounts/unlink`, { body: { accountId } }),
      409,
      denied
    )
    await expectJson(
      await call(`${api}/accounts/unlink`, {
        body: { accountId: foreign.linkedAccounts[0]?.accountId }
      }),
      404,
      denied
    )
    await expectJson(
      await call(`${api}/password`, {
        body: { ...passwordBody, currentPassword: "wrong-synthetic-password" }
      }),
      400,
      denied
    )
    expect(await read(call)).toStrictEqual(before)
    expect(await read(otherUser)).toStrictEqual(foreign)

    const sessionId = before.sessions.find(
      (row) => row.userAgent === "fixture-second"
    )?.sessionId
    await expectJson(
      await call(revoke, { body: { sessionId } }),
      200,
      confirmed
    )
    await expectJson(await device(api), 401, denied)
    await expectJson(await call(revoke, { body: { sessionId } }), 404, denied)
    await expectJson(
      await call(`${api}/sessions/revoke-others`, { body: {} }),
      200,
      confirmed
    )
    await expectJson(await third(api), 401, denied)
    expect((await read(call)).sessions).toStrictEqual(
      before.sessions.filter((row) => row.current)
    )

    await signIn(device)
    const changed = await call(`${api}/password`, { body: passwordBody })
    expect(changed.status).toBe(200)
    expect(changed.headers.get("Cache-Control")).toBe("no-store")
    expect(changed.headers.has("Set-Cookie")).toBe(true)
    expect(await changed.json()).toStrictEqual(confirmed)
    const after = await read(call)
    expect(after.sessions).toHaveLength(1)
    expect(after.sessions[0]?.sessionId).not.toBe(
      before.sessions.find((row) => row.current)?.sessionId
    )
    await expectJson(await device(api), 401, denied)
    expect(
      (await device("/api/auth/sign-in/email", { body: fixture })).status
    ).toBe(401)
    expect(
      (
        await device("/api/auth/sign-in/email", {
          body: { ...fixture, password: passwordBody.newPassword }
        })
      ).status
    ).toBe(200)
    expect(await read(otherUser)).toStrictEqual(foreign)

    const all = await call(`${api}/sessions/revoke-all`, { body: {} })
    expect(all.status).toBe(200)
    expect(all.headers.get("Cache-Control")).toBe("no-store")
    expect(all.headers.has("Set-Cookie")).toBe(true)
    expect(await all.json()).toStrictEqual(confirmed)
    await expectJson(await call(api), 401, denied)
    await expectJson(await device(api), 401, denied)
    expect(await read(otherUser)).toStrictEqual(foreign)
  } finally {
    await example.close()
  }
})
