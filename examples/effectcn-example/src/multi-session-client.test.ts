import {
  ReadAccountSettings,
  RemoveAccountSession,
  SwitchAccountSession
} from "@better-auth-ui/effect-ui"
import { betterAuth } from "better-auth"
import { createAuthClient } from "better-auth/client"
import { multiSessionClient } from "better-auth/client/plugins"
import { getMigrations } from "better-auth/db/migration"
import { multiSession } from "better-auth/plugins"
import { Array, Effect, Predicate, Schema } from "effect"
import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { expect, test } from "vitest"
import { multiSessionLayer } from "./components/auth/multi-session/client"

const baseURL = "http://localhost:3050"

function fixture(send: (request: Request) => Response | Promise<Response>) {
  const client = createAuthClient({
    baseURL,
    plugins: [multiSessionClient()],
    fetchOptions: {
      customFetchImpl: (input, init) =>
        Promise.resolve(send(new Request(input, init)))
    }
  })
  const layer = multiSessionLayer(client)
  const run = <A>(
    effect: Effect.Effect<
      A,
      never,
      ReadAccountSettings | RemoveAccountSession | SwitchAccountSession
    >
  ) => effect.pipe(Effect.provide(layer), Effect.runPromise)
  return {
    client,
    read: () => run(ReadAccountSettings.make().effect),
    activate: (sessionId: string) =>
      run(SwitchAccountSession.make({ sessionId }).effect),
    remove: (sessionId: string) =>
      run(RemoveAccountSession.make({ sessionId }).effect)
  }
}

test("stock SQLite sessions switch, reject stale ids, and fall back before signing out", async ({
  onTestFinished
}) => {
  const database = new DatabaseSync(":memory:")
  onTestFinished(() => {
    database.close()
  })
  const options = {
    database,
    baseURL,
    secret: randomBytes(32).toString("hex"),
    logger: { disabled: true },
    plugins: [multiSession()],
    emailAndPassword: { enabled: true }
  }
  const { runMigrations } = await getMigrations(options)
  await runMigrations()
  const auth = betterAuth(options)
  const cookies = new Map<string, string>()
  const { client, read, activate, remove } = fixture(async (request) => {
    request.headers.set("origin", baseURL)
    request.headers.set(
      "cookie",
      Array.map([...cookies], ([key, value]) => `${key}=${value}`).join("; ")
    )
    const response = await auth.handler(request)
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = ""] = cookie.split(";")
      const separator = pair.indexOf("=")
      const key = pair.slice(0, separator)
      const value = pair.slice(separator + 1)
      if (value) {
        cookies.set(key, value)
      } else {
        cookies.delete(key)
      }
    }
    return response
  })
  expect(await read()).toStrictEqual({ _tag: "SignedOut" })
  for (const name of ["First", "Second"]) {
    const result = await client.signUp.email({
      name,
      email: `${name.toLowerCase()}@example.test`,
      password: randomBytes(16).toString("hex")
    })
    expect(result.error).toBeNull()
  }
  const state = await read()
  if (!Predicate.isTagged(state, "Loaded"))
    throw new Error("Expected two signed-in users")
  const [second, first] = state.sessions
  if (!first || !second) throw new Error("Missing session")
  expect(state).toStrictEqual({
    _tag: "Loaded",
    profile: {
      name: "Second",
      email: "second@example.test",
      username: null,
      image: null,
      emailVerified: false
    },
    sessions: [
      {
        sessionId: expect.any(String),
        name: "Second",
        email: "second@example.test",
        image: null,
        active: true
      },
      {
        sessionId: expect.any(String),
        name: "First",
        email: "first@example.test",
        image: null,
        active: false
      }
    ]
  })
  expect(await activate(first.sessionId)).toBe("confirmed")
  expect(await read()).toMatchObject({ profile: { name: "First" } })
  expect(await remove(first.sessionId)).toBe("confirmed")
  expect(await activate(first.sessionId)).toBe("unconfirmed")
  expect(await remove(first.sessionId)).toBe("unconfirmed")
  expect(await read()).toMatchObject({
    profile: { name: "Second" },
    sessions: [second]
  })
  expect(await remove(second.sessionId)).toBe("confirmed")
  expect(await read()).toStrictEqual({ _tag: "SignedOut" })
})

const current = {
  session: { id: "a", userId: "u", token: "private-a" },
  user: {
    id: "u",
    name: "A",
    email: "a@example.test",
    image: "https://example.test/avatar",
    emailVerified: true
  }
}
const other = {
  session: { id: "b", userId: "v", token: "private-b" },
  user: {
    ...current.user,
    id: "v",
    name: "B",
    email: "b@example.test",
    image: "data:image/png;base64,AAAA"
  }
}

test("projects only safe fields and forwards fresh query options", async () => {
  const requests: URL[] = []
  const { read } = fixture((request) => {
    requests.push(new URL(request.url))
    return Response.json(
      request.url.includes("get-session") ? current : [other, current, current]
    )
  })
  expect(await read()).toStrictEqual({
    _tag: "Loaded",
    profile: {
      name: "A",
      email: "a@example.test",
      image: null,
      username: null,
      emailVerified: true
    },
    sessions: [
      {
        sessionId: "a",
        active: true,
        name: "A",
        email: "a@example.test",
        image: null
      },
      {
        sessionId: "b",
        active: false,
        name: "B",
        email: "b@example.test",
        image: other.user.image
      }
    ]
  })
  expect(requests[0]?.searchParams.get("disableCookieCache")).toBe("true")
  expect(requests[0]?.searchParams.get("disableRefresh")).toBe("true")
})

test("rejects errors, mismatched users and invalid session ids without exposing payloads", async () => {
  for (const reply of [
    () => Response.json({ message: "private" }, { status: 500 }),
    () => Response.json({ ...current, user: other.user }),
    () =>
      Response.json({
        ...current,
        session: { ...current.session, id: "bad/id" }
      }),
    () => {
      throw new Error("private")
    }
  ]) {
    const { read } = fixture(reply)
    expect(await read()).toStrictEqual({ _tag: "Unavailable" })
  }
})

test("cancelling a read aborts the underlying request", async () => {
  const started = Promise.withResolvers<AbortSignal>()
  const { client } = fixture((request) => {
    started.resolve(request.signal)
    return new Promise<Response>((_resolve, reject) => {
      request.signal.addEventListener("abort", () => {
        reject(new Error("cancelled"))
      })
    })
  })
  const controller = new AbortController()
  const result = ReadAccountSettings.make().effect.pipe(
    Effect.provide(multiSessionLayer(client)),
    (effect) => Effect.runPromiseExit(effect, { signal: controller.signal })
  )
  const signal = await started.promise
  controller.abort()
  await result
  expect(signal.aborted).toBe(true)
})

test("removing an inactive session resolves its token again and preserves the active user", async () => {
  let lists = 0
  let removed = false
  const { read, remove } = fixture(async (request) => {
    if (request.url.includes("get-session")) return Response.json(current)
    if (request.url.includes("list-device-sessions")) {
      lists++
      const member = {
        ...other,
        session: { ...other.session, token: `rotated-${lists}` }
      }
      return Response.json(removed ? [current] : [member, current])
    }
    const body: unknown = await request.json()
    removed =
      request.url.endsWith("revoke") &&
      Schema.is(Schema.Struct({ sessionToken: Schema.Literal("rotated-2") }))(
        body
      )
    return Response.json({ status: removed })
  })
  expect(await read()).toMatchObject({ _tag: "Loaded" })
  expect(await remove("b")).toBe("confirmed")
  expect(lists).toBe(3)
})

test("requires matching activation, revoke status and authoritative follow-up", async () => {
  for (const mismatch of [true, false]) {
    let mutated = false
    const { activate, remove } = fixture((request) => {
      if (request.url.includes("get-session"))
        return Response.json(mutated && mismatch ? other : current)
      if (request.url.includes("list-device-sessions"))
        return Response.json(mutated && mismatch ? [current] : [current, other])
      mutated = true
      if (request.url.endsWith("set-active"))
        return Response.json(mismatch ? current : other)
      return Response.json({ status: !mismatch })
    })
    expect(await activate("b")).toBe("unconfirmed")
    mutated = false
    expect(await remove("b")).toBe("unconfirmed")
  }
})
