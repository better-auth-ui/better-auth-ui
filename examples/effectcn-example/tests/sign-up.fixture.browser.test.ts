import { Array } from "effect"
import { type APIRequestContext, request } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

const signupPath = "/api/auth/sign-up/email"
const sessionPath =
  "/api/auth/get-session?disableRefresh=true&disableCookieCache=true"
const accountPath = "/settings/account"
const registration = {
  name: "Fixture registration",
  email: "registration@example.test",
  username: "fixture.registration",
  password: "synthetic-registration-password"
}

async function withFixture(
  run: (newContext: () => Promise<APIRequestContext>) => Promise<void>
) {
  const example = await startExample({ port: 0, database: "fixture" })
  const contexts: APIRequestContext[] = []
  try {
    await run(async () => {
      const context = await request.newContext({
        baseURL: example.origin,
        extraHTTPHeaders: { Origin: example.origin },
        maxRedirects: 0
      })
      contexts.push(context)
      return context
    })
  } finally {
    try {
      await Promise.all(Array.map(contexts, (context) => context.dispose()))
    } finally {
      await example.close()
    }
  }
}

async function expectAnonymous(context: APIRequestContext) {
  const session = await context.get(sessionPath)
  expect(session.status()).toBe(200)
  expect(Object.is(await session.json(), null)).toBe(true)
  const account = await context.get(accountPath)
  expect(account.status()).toBe(303)
  expect(account.headers()["location"]).toBe("/auth/sign-in")
  expect(account.headers()["cache-control"]).toBe("no-store")
}

it("registers and immediately authorizes the unverified user's own session", () =>
  withFixture(async (newContext) => {
    const caller = await newContext()
    await expectAnonymous(caller)
    const signup = await caller.post(signupPath, { data: registration })
    expect(signup.status()).toBe(200)
    expect(signup.headers()["location"]).toBeUndefined()
    expect(signup.headers()["cache-control"]).toBe("no-store")

    const session = await caller.get(sessionPath)
    expect(session.status()).toBe(200)
    const { user } = (await session.json()) as {
      user?: { email?: unknown; username?: unknown; emailVerified?: unknown }
    }
    expect(Object.is(user?.email, registration.email)).toBe(true)
    expect(Object.is(user?.username, registration.username)).toBe(true)
    expect(Object.is(user?.emailVerified, false)).toBe(true)

    for (let visit = 0; visit < 2; visit++) {
      const account = await caller.get(accountPath)
      expect(account.status()).toBe(200)
      expect(account.headers()["cache-control"]).toBe("no-store")
    }
    await expectAnonymous(await newContext())
  }))

it.each([
  ["an omitted", undefined],
  ["an empty", ""],
  ["a too-short", "ab"]
] as const)(
  "rejects %s username without creating an account",
  (_case, username) =>
    withFixture(async (newContext) => {
      const caller = await newContext()
      const rejected = await caller.post(signupPath, {
        data: { ...registration, username }
      })
      expect(rejected.status()).toBe(400)
      expect(rejected.headers()["cache-control"]).toBe("no-store")
      await expectAnonymous(caller)

      // The same email must still be available for a corrected submission.
      const corrected = await caller.post(signupPath, { data: registration })
      expect(corrected.status()).toBe(200)
    })
)

it("admits only POST for signup and username sign-in and retains Better Auth's origin guard", () =>
  withFixture(async (newContext) => {
    const caller = await newContext()
    expect((await caller.get(signupPath)).status()).toBe(404)
    const usernameSignIn = "/api/auth/sign-in/username"
    expect((await caller.get(usernameSignIn)).status()).toBe(404)
    const foreign = await caller.post(usernameSignIn, {
      headers: { Origin: "https://foreign.example.test" },
      data: { username: registration.username, password: registration.password }
    })
    expect(foreign.status()).toBe(403)
    const rejected = await caller.post(signupPath, {
      headers: { Origin: "https://foreign.example.test" },
      data: registration
    })
    expect(rejected.status()).toBe(403)
    await expectAnonymous(caller)
    const permitted = await caller.post(signupPath, { data: registration })
    expect(permitted.status()).toBe(200)
  }))
