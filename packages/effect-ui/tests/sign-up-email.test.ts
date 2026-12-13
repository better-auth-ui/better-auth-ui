import { Cause, Effect, Exit, Redacted } from "effect"
import { expect, test, vi } from "vitest"

import { SignUpEmail, signUpEmailLayer } from "../src"

type Client = Parameters<typeof signUpEmailLayer>[0]

const newUser = { id: "fixture-new-user" }
const existingUser = { id: "fixture-existing-user" }
const signup = { data: { user: newUser, token: "fixture-token" }, error: null }
const session = (user = newUser, userId = user.id) => ({
  data: { session: { userId, token: "fixture-session-token" }, user },
  error: null
})
const fields = {
  name: "Fixture User",
  email: " Fixture@Example.TEST ",
  username: "Fixture_User",
  password: " test only! "
}

function client() {
  return {
    signUp: {
      email: vi.fn<Client["signUp"]["email"]>().mockResolvedValue(signup)
    },
    getSession: vi.fn<Client["getSession"]>().mockResolvedValue(session())
  }
}

function command(input = fields) {
  return SignUpEmail.make({
    name: Redacted.make(input.name),
    email: Redacted.make(input.email),
    username: Redacted.make(input.username),
    password: Redacted.make(input.password)
  })
}

function register(auth: Client, input = fields) {
  return command(input).effect.pipe(Effect.provide(signUpEmailLayer(auth)))
}

const unconfirmed = { _tag: "Unconfirmed" }
const accepted = { _tag: "Accepted" }

test("registers once and confirms the new session", async () => {
  const auth = client()
  const started = Promise.withResolvers<true>()
  const response = Promise.withResolvers<typeof signup>()
  auth.signUp.email.mockImplementation(() => {
    started.resolve(true)
    return response.promise
  })
  const result = Effect.runPromise(register(auth))
  await started.promise
  expect(auth.getSession).not.toHaveBeenCalled()
  response.resolve(signup)

  expect(await result).toStrictEqual(accepted)
  expect(auth.signUp.email).toHaveBeenCalledExactlyOnceWith({
    ...fields,
    email: "fixture@example.test",
    fetchOptions: expect.any(Object)
  })
  const signal = auth.signUp.email.mock.calls[0]?.[0].fetchOptions.signal
  expect(signal).toBeInstanceOf(AbortSignal)
  expect(auth.getSession).toHaveBeenCalledExactlyOnceWith({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions: expect.objectContaining({ signal })
  })
  for (const value of Object.values(fields)) {
    expect(JSON.stringify(command())).not.toContain(value)
  }
})

test.each([
  ["name", " "],
  ["email", " "],
  ["username", " "],
  ["password", "x".repeat(7)],
  ["password", "x".repeat(129)]
] as const)("rejects invalid %s before IO", async (field, value) => {
  const auth = client()
  expect(
    await Effect.runPromise(register(auth, { ...fields, [field]: value }))
  ).toStrictEqual({ _tag: "Rejected" })
  expect(auth.signUp.email).not.toHaveBeenCalled()
  expect(auth.getSession).not.toHaveBeenCalled()
})

test.each([8, 128])("preserves %i password characters", async (length) => {
  const auth = client()
  const password = ` ${"x".repeat(length - 2)} `
  expect(
    await Effect.runPromise(register(auth, { ...fields, password }))
  ).toStrictEqual(accepted)
  expect(auth.signUp.email.mock.calls[0]?.[0].password).toBe(password)
})

test.each([
  ["no response data", { data: null, error: null }],
  ["no issued token", { ...signup, data: { user: newUser, token: null } }],
  [
    "no identified user",
    { ...signup, data: { ...signup.data, user: { id: "" } } }
  ],
  ["provider rejection", { data: null, error: { message: "fixture only" } }],
  ["network failure", null]
] as const)("does not check the session after %s", async (_, reply) => {
  const auth = client()
  if (reply) auth.signUp.email.mockResolvedValue(reply)
  else auth.signUp.email.mockRejectedValue(new Error("fixture only"))
  expect(await Effect.runPromise(register(auth))).toStrictEqual(unconfirmed)
  expect(auth.signUp.email).toHaveBeenCalledTimes(1)
  expect(auth.getSession).not.toHaveBeenCalled()
})

test.each([
  ["no session", { data: null, error: null }],
  ["an existing session", session(existingUser)],
  ["a mismatched session owner", session(newUser, existingUser.id)],
  ["a mismatched session user", session(existingUser, newUser.id)],
  ["a provider error", { ...session(), error: { message: "fixture only" } }],
  ["a network failure", null]
] as const)("remains unconfirmed with %s", async (_, reply) => {
  const auth = client()
  if (reply) auth.getSession.mockResolvedValue(reply)
  else auth.getSession.mockRejectedValue(new Error("fixture only"))
  expect(await Effect.runPromise(register(auth))).toStrictEqual(unconfirmed)
  expect(auth.signUp.email).toHaveBeenCalledTimes(1)
  expect(auth.getSession).toHaveBeenCalledTimes(1)
})

test.each(["signup", "session"] as const)(
  "interruption during %s prevents acceptance",
  async (stage) => {
    const auth = client()
    const started = Promise.withResolvers<AbortSignal>()
    const released = Promise.withResolvers<true>()
    if (stage === "signup") {
      auth.signUp.email.mockImplementation(async ({ fetchOptions }) => {
        started.resolve(fetchOptions.signal)
        await released.promise
        return signup
      })
    } else {
      auth.getSession.mockImplementation(async ({ fetchOptions }) => {
        started.resolve(fetchOptions.signal)
        await released.promise
        return session()
      })
    }
    const controller = new AbortController()

    const result = Effect.runPromiseExit(register(auth), {
      signal: controller.signal
    })
    const signal = await started.promise

    controller.abort()

    expect(signal.aborted).toBe(true)
    const exit = await result
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(
      true
    )
    released.resolve(true)
    await released.promise
    await Promise.resolve()
    expect(auth.signUp.email).toHaveBeenCalledTimes(1)
    expect(auth.getSession).toHaveBeenCalledTimes(stage === "signup" ? 0 : 1)
  }
)
