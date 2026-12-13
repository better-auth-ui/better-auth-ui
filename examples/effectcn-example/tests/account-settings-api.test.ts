import { Array, Option, Schema } from "effect"
import assert from "node:assert/strict"
import { test } from "node:test"
import { isDeepStrictEqual } from "node:util"
import { fixture, startExample } from "../server/example.ts"

const api = "/api/auth/account-settings"
const denied = { error: "Account settings request not confirmed" }
const avatar =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4z8AAAAMBAQCc479ZAAAAAElFTkSuQmCC"
const rasterAvatars = [
  avatar,
  "data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z",
  "data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=",
  "data:image/gif;base64,R0lGODlhAQABAIAAAExpcf8AACH5BAUAAAAALAAAAAABAAEAAAICTAEAOw=="
]

function browser(
  origin: string,
  {
    publicOrigin = origin,
    cookies = new Map<string, string>()
  }: { publicOrigin?: string; cookies?: Map<string, string> } = {}
) {
  return async (
    path: string,
    options: {
      body?: object
      foreign?: boolean
      omitOrigin?: boolean
      requestHeaders?: HeadersInit
    } = {}
  ) => {
    const { body, foreign, omitOrigin, requestHeaders } = options
    const headers = new Headers({
      Cookie: [...cookies.values()].join("; ")
    })
    if (body !== undefined) {
      headers.set("Content-Type", "application/json")
      if (!omitOrigin) {
        headers.set(
          "Origin",
          foreign ? "http://foreign.example.test" : publicOrigin
        )
      }
    }
    new Headers(requestHeaders).forEach((value, name) => {
      headers.set(name, value)
    })
    const response = await fetch(origin + path, {
      headers,
      method: body === undefined ? "GET" : "POST",
      redirect: "manual",
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1)[0] ?? ""
      const name = pair.slice(0, pair.indexOf("="))
      if (/;\s*Max-Age=0(?:;|$)/iu.test(cookie)) {
        cookies.delete(name)
      } else {
        cookies.set(name, pair)
      }
    }
    return response
  }
}

const AccountState = Schema.Struct({
  profile: Schema.Struct({
    name: Schema.String,
    username: Schema.NullOr(Schema.String),
    email: Schema.String,
    image: Schema.NullOr(Schema.String),
    emailVerified: Schema.Boolean
  }),
  sessions: Schema.Array(
    Schema.Struct({
      sessionId: Schema.String,
      name: Schema.String,
      email: Schema.String,
      image: Schema.NullOr(Schema.String),
      active: Schema.Boolean
    })
  )
})

const decodeAccountState = Schema.decodeUnknownOption(AccountState, {
  onExcessProperty: "error"
})

async function readAccount(response: Response) {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.equal(response.headers.getSetCookie().length, 0)
  const body: unknown = await response.json()
  const state = decodeAccountState(body)
  assert.ok(Option.isSome(state), "Expected only account display fields")
  return state.value
}

function activeSession(state: typeof AccountState.Type) {
  const row = Array.findFirst(state.sessions, (session) => session.active)
  assert.ok(Option.isSome(row))
  return row.value
}

async function expectJson(response: Response, status: number, body: unknown) {
  assert.equal(response.status, status)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.equal(response.headers.get("location"), null)
  const received: unknown = await response.json()
  assert.ok(
    isDeepStrictEqual(received, body),
    "Unexpected account response body"
  )
}

export async function requireFixtureOptIn(): Promise<void> {
  const example = await startExample({ port: 0, database: "fixture" })
  try {
    const call = browser(example.origin)
    assert.equal((await call(api)).status, 404)
    assert.equal(
      (await call(`${api}/profile`, { body: { name: "Other" } })).status,
      404
    )
  } finally {
    await example.close()
  }
}

export async function verifyProfileAndEmailChanges(): Promise<void> {
  const delivered: { email: string; code: string }[] = []
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true,
    captureAccountEmailChangeOtp: (message) => {
      delivered.push(message)
    }
  })
  try {
    const call = browser(example.origin)
    const requestChange = `${api}/email/request`
    const confirmChange = `${api}/email/confirm`
    const nextEmail = "changed@example.test"
    await expectJson(await call(api), 401, denied)
    await expectJson(
      await call(requestChange, { body: { newEmail: nextEmail } }),
      401,
      denied
    )
    assert.equal(delivered.length, 0)
    assert.equal(
      (await call("/api/auth/sign-in/email", { body: fixture })).status,
      200
    )

    const initialBody = await readAccount(await call(api))
    const { sessionId } = activeSession(initialBody)
    assert.ok(sessionId)
    assert.deepEqual(initialBody, {
      profile: {
        name: fixture.name,
        username: "fixture.account",
        email: fixture.email,
        image: null,
        emailVerified: false
      },
      sessions: [
        {
          sessionId,
          name: fixture.name,
          email: fixture.email,
          image: null,
          active: true
        }
      ]
    })

    for (const options of [
      { body: { name: "Rejected" }, foreign: true },
      { body: { name: "Rejected" }, omitOrigin: true }
    ]) {
      await expectJson(await call(`${api}/profile`, options), 403, denied)
    }
    await expectJson(
      await call(`${api}/profile`, {
        body: { name: "Rejected", emailVerified: true }
      }),
      400,
      denied
    )
    await expectJson(
      await call(`${api}/profile`, {
        body: { image: "https://foreign.example.test/avatar.png" }
      }),
      400,
      denied
    )
    await expectJson(await call(api), 200, initialBody)
    const profile = {
      name: "Updated account",
      username: "updated.account",
      image: avatar
    }
    await expectJson(await call(`${api}/profile`, { body: profile }), 200, {
      confirmed: true
    })

    await expectJson(
      await call(requestChange, {
        body: { newEmail: "real-address@example.com" }
      }),
      400,
      denied
    )
    assert.equal(
      (
        await call("/api/auth/email-otp/request-email-change", {
          body: { newEmail: nextEmail }
        })
      ).status,
      404
    )
    await expectJson(
      await call("/api/auth/email-otp/send-verification-otp", {
        body: { email: fixture.email, type: "change-email" }
      }),
      403,
      { error: "Verification request not confirmed" }
    )
    assert.equal(delivered.length, 0)
    await expectJson(
      await call(requestChange, { body: { newEmail: nextEmail } }),
      200,
      { confirmed: true }
    )
    assert.equal(delivered.length, 1)
    const delivery = delivered[0]
    assert.ok(delivery)
    assert.equal(delivery.email, nextEmail)
    assert.ok(
      /^\d{6}$/u.test(delivery.code),
      "Expected a six-digit private code"
    )
    const current = {
      profile: { ...profile, email: fixture.email, emailVerified: false },
      sessions: [
        {
          sessionId,
          name: profile.name,
          email: fixture.email,
          image: avatar,
          active: true
        }
      ]
    }
    await expectJson(await call(api), 200, current)
    await expectJson(
      await call(confirmChange, {
        body: { newEmail: nextEmail, otp: delivery.code },
        foreign: true
      }),
      403,
      denied
    )
    await expectJson(
      await call(confirmChange, {
        body: {
          newEmail: nextEmail,
          otp: delivery.code === "000000" ? "111111" : "000000"
        }
      }),
      400,
      denied
    )
    await expectJson(await call(api), 200, current)
    await expectJson(
      await call(confirmChange, {
        body: { newEmail: nextEmail, otp: delivery.code }
      }),
      200,
      { confirmed: true }
    )
    const updated = {
      profile: {
        ...current.profile,
        email: nextEmail,
        emailVerified: true
      },
      sessions: [
        {
          sessionId,
          name: profile.name,
          email: nextEmail,
          image: avatar,
          active: true
        }
      ]
    }
    await expectJson(await call(api), 200, updated)
    await expectJson(
      await call(confirmChange, {
        body: { newEmail: nextEmail, otp: delivery.code }
      }),
      400,
      denied
    )
    await expectJson(
      await call(`${api}/profile`, { body: { image: null } }),
      200,
      { confirmed: true }
    )
    await expectJson(await call(api), 200, {
      profile: { ...updated.profile, image: null },
      sessions: [
        {
          sessionId,
          name: profile.name,
          email: nextEmail,
          image: null,
          active: true
        }
      ]
    })
  } finally {
    await example.close()
  }
}

export async function verifySessionMembership(): Promise<void> {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true
  })
  try {
    const call = browser(example.origin)
    const otherDevice = browser(example.origin)
    const second = {
      name: "Second account",
      email: "second@example.test",
      username: "second.account",
      password: "synthetic-second-password"
    }
    const outsider = {
      name: "Outsider",
      email: "outsider@example.test",
      username: "outsider.account",
      password: "synthetic-outsider-password"
    }
    assert.equal(
      (await otherDevice("/api/auth/sign-up/email", { body: outsider })).status,
      200
    )
    const outsiderState = await readAccount(await otherDevice(api))
    const { sessionId: foreignSessionId } = activeSession(outsiderState)

    assert.equal(
      (await call("/api/auth/sign-in/email", { body: fixture })).status,
      200
    )
    const first = activeSession(await readAccount(await call(api)))
    const { sessionId: firstSessionId } = first
    assert.equal(
      (await call("/api/auth/sign-up/email", { body: second })).status,
      200
    )
    const both = await readAccount(await call(api))
    const secondSession = activeSession(both)
    const { sessionId: secondSessionId } = secondSession
    assert.notEqual(secondSessionId, firstSessionId)
    assert.deepEqual(both.sessions, [
      {
        sessionId: secondSessionId,
        name: second.name,
        email: second.email,
        image: null,
        active: true
      },
      {
        sessionId: firstSessionId,
        name: fixture.name,
        email: fixture.email,
        image: null,
        active: false
      }
    ])

    for (const operation of ["switch", "remove"]) {
      const path = `${api}/sessions/${operation}`
      await expectJson(
        await call(path, { body: { sessionId: foreignSessionId } }),
        404,
        denied
      )
      await expectJson(
        await call(path, {
          body: { sessionId: firstSessionId },
          foreign: true
        }),
        403,
        denied
      )
      await expectJson(
        await browser(example.origin)(path, {
          body: { sessionId: firstSessionId }
        }),
        401,
        denied
      )
      await expectJson(await call(api), 200, both)
      await expectJson(await otherDevice(api), 200, outsiderState)
    }
    await expectJson(
      await call(`${api}/sessions/switch`, {
        body: { sessionId: firstSessionId }
      }),
      200,
      { confirmed: true }
    )
    const switched = await readAccount(await call(api))
    assert.equal(switched.profile.email, fixture.email)
    assert.deepEqual(switched.sessions, [
      first,
      { ...secondSession, active: false }
    ])
    await expectJson(
      await call(`${api}/sessions/remove`, {
        body: { sessionId: firstSessionId }
      }),
      200,
      { confirmed: true }
    )
    const remaining = await readAccount(await call(api))
    assert.equal(remaining.profile.email, second.email)
    assert.deepEqual(remaining.sessions, [secondSession])
    await expectJson(
      await call(`${api}/sessions/remove`, {
        body: { sessionId: secondSessionId }
      }),
      200,
      { confirmed: true }
    )
    await expectJson(await call(api), 401, denied)
  } finally {
    await example.close()
  }
}

export async function verifyTrustedProxyOrigin(): Promise<void> {
  const publicOrigin = "http://127.0.0.1:1"
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true,
    publicOrigin
  })
  try {
    const call = browser(example.origin, { publicOrigin })
    assert.notEqual(example.origin, publicOrigin)
    assert.equal(
      (await call("/api/auth/sign-in/email", { body: fixture })).status,
      200
    )

    const initial = await readAccount(
      await call(api, {
        requestHeaders: { "Sec-Fetch-Site": "same-origin" }
      })
    )
    const patch = { name: "Proxy profile" }
    const path = `${api}/profile`
    await expectJson(
      await call(path, {
        body: patch,
        foreign: true,
        requestHeaders: {
          "X-Forwarded-Host": "127.0.0.1:1",
          "X-Forwarded-Proto": "http"
        }
      }),
      403,
      denied
    )
    await expectJson(
      await call(path, {
        body: patch,
        requestHeaders: { Origin: example.origin }
      }),
      403,
      denied
    )
    for (const site of ["same-site", "cross-site"]) {
      await expectJson(
        await call(api, { requestHeaders: { "Sec-Fetch-Site": site } }),
        403,
        denied
      )
      await expectJson(
        await call(path, {
          body: patch,
          requestHeaders: { "Sec-Fetch-Site": site }
        }),
        403,
        denied
      )
    }
    await expectJson(await call(`${api}?unexpected=1`), 404, denied)
    await expectJson(await call(api), 200, initial)
    await expectJson(
      await call(path, {
        body: patch,
        requestHeaders: { "Sec-Fetch-Site": "same-origin" }
      }),
      200,
      { confirmed: true }
    )
    const updated = await readAccount(await call(api))
    assert.equal(updated.profile.name, patch.name)
    assert.equal(activeSession(updated).name, patch.name)
  } finally {
    await example.close()
  }
}

export async function verifyAvatarRasterValidation(): Promise<void> {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true
  })
  try {
    const call = browser(example.origin)
    assert.equal(
      (await call("/api/auth/sign-in/email", { body: fixture })).status,
      200
    )
    const profilePath = `${api}/profile`
    for (const image of rasterAvatars) {
      await expectJson(await call(profilePath, { body: { image } }), 200, {
        confirmed: true
      })
      const state = await readAccount(await call(api))
      assert.equal(state.profile.image, image)
      assert.equal(activeSession(state).image, image)
    }

    const initial = await readAccount(await call(api))
    for (const image of [
      "data:image/png;base64,AAAA",
      "data:image/png;base64,iVBORw0KGgo=",
      avatar.replace("WP4z8AA", "WP4z9AA"),
      avatar.replace("image/png", "image/jpeg")
    ]) {
      await expectJson(
        await call(profilePath, { body: { name: "Rejected profile", image } }),
        400,
        denied
      )
      await expectJson(await call(api), 200, initial)
    }
  } finally {
    await example.close()
  }
}

const register = (index: number) => ({
  name: `Account ${index}`,
  email: `capacity-${index}@example.test`,
  username: `capacity.${index}`,
  password: "synthetic-capacity-password"
})

export async function verifyActiveSessionAtDeviceCapacity(): Promise<void> {
  const example = await startExample({
    port: 0,
    database: "fixture",
    enableAccountSettings: true
  })
  try {
    const cookies = new Map<string, string>()
    const call = browser(example.origin, { cookies })
    const separate = browser(example.origin)
    assert.equal(
      (await separate("/api/auth/sign-up/email", { body: register(0) })).status,
      200
    )
    const separateState = await readAccount(await separate(api))
    for (const index of [1, 2, 3, 4, 5, 6]) {
      const response = await call("/api/auth/sign-up/email", {
        body: register(index)
      })
      assert.equal(response.status, 200)
    }

    const before = await readAccount(await call(api))
    const active = activeSession(before)
    assert.equal(active.email, register(6).email)
    assert.equal(before.sessions.length, 6)
    const other = Array.filter(before.sessions, (row) => !row.active)
    const switchTo = other[0]
    const removeOther = other[1]
    assert.ok(switchTo && removeOther)
    const remove = `${api}/sessions/remove`
    const switchAccount = `${api}/sessions/switch`
    for (const operation of [remove, switchAccount]) {
      await expectJson(
        await call(operation, {
          body: {
            sessionId: active.sessionId,
            sessionToken: "rejected-client-token"
          }
        }),
        400,
        denied
      )
      await expectJson(
        await call(operation, {
          body: { sessionId: activeSession(separateState).sessionId }
        }),
        404,
        denied
      )
      await expectJson(
        await separate(operation, { body: { sessionId: active.sessionId } }),
        404,
        denied
      )
    }
    await expectJson(await call(api), 200, before)
    const staleRequest = browser(example.origin, { cookies: new Map(cookies) })
    await expectJson(
      await call(remove, { body: { sessionId: active.sessionId } }),
      200,
      { confirmed: true }
    )
    await expectJson(await staleRequest(api), 401, denied)
    const after = await readAccount(await call(api))
    assert.equal(after.profile.email, activeSession(after).email)
    assert.deepEqual(
      Array.map(after.sessions, (row) => ({ ...row, active: false })).toSorted(
        (a, b) => a.email.localeCompare(b.email)
      ),
      other.toSorted((a, b) => a.email.localeCompare(b.email))
    )
    await expectJson(
      await call(remove, { body: { sessionId: active.sessionId } }),
      404,
      denied
    )
    await expectJson(
      await call(switchAccount, { body: { sessionId: switchTo.sessionId } }),
      200,
      { confirmed: true }
    )
    const switched = await readAccount(await call(api))
    assert.equal(activeSession(switched).sessionId, switchTo.sessionId)
    await expectJson(
      await call(remove, { body: { sessionId: removeOther.sessionId } }),
      200,
      { confirmed: true }
    )
    const remaining = await readAccount(await call(api))
    assert.deepEqual(remaining, {
      ...switched,
      sessions: Array.filter(
        switched.sessions,
        (row) => row.sessionId !== removeOther.sessionId
      )
    })
    await expectJson(await separate(api), 200, separateState)
  } finally {
    await example.close()
  }
}

if (import.meta.main) {
  void test(
    "profile changes decode supported avatar formats and reject broken bytes atomically",
    verifyAvatarRasterValidation
  )
  void test(
    "the current session can be removed at device capacity without revoking other accounts",
    verifyActiveSessionAtDeviceCapacity
  )
  void test(
    "account settings accepts the configured proxy origin, not forwarded client origins",
    verifyTrustedProxyOrigin
  )
  void test(
    "account operations require explicit local fixture opt-in",
    requireFixtureOptIn
  )
  void test(
    "profile and new-email ownership are bounded, private, and persisted by Better Auth",
    verifyProfileAndEmailChanges
  )
  void test(
    "switch and remove require a current session and a Better Auth device membership",
    verifySessionMembership
  )
}
