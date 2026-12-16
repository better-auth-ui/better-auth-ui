import { Cause, Effect, Exit } from "effect"
import { expect, test, vi } from "vitest"

import {
  SessionStatus,
  SignOut,
  sessionStatusLayer,
  signOutLayer
} from "../src"

type Client = Parameters<typeof signOutLayer>[0]

const signedIn = {
  data: {
    session: { userId: "fixture-user", token: "fixture-token" },
    user: { id: "fixture-user", email: "fixture@example.test" }
  },
  error: null
}
const mismatched = {
  ...signedIn,
  data: { ...signedIn.data, user: { id: "different-fixture-user" } }
}
const anonymous = { data: null, error: null }
const providerError = { data: null, error: { message: "fixture error" } }
const signedOut = { data: { success: true }, error: null }
const refused = { data: { success: false }, error: null }
const offline = () => Promise.reject(new Error("fixture offline"))

type SessionRequest = Parameters<Client["getSession"]>[0]
type SessionReply = Awaited<ReturnType<Client["getSession"]>>

async function sessionReply(
  { fetchOptions }: SessionRequest,
  reply: SessionReply
): Promise<SessionReply> {
  if (reply === anonymous) {
    await fetchOptions.onResponse({ response: Response.json(null) })
  }
  return reply
}

function client() {
  return {
    getSession: vi
      .fn<Client["getSession"]>()
      .mockImplementation((options) => sessionReply(options, anonymous)),
    signOut: vi.fn<Client["signOut"]>().mockResolvedValue(signedOut)
  } satisfies Client
}

function readStatus(auth: Client) {
  return SessionStatus.make().effect.pipe(
    Effect.provide(sessionStatusLayer(auth))
  )
}

function signOut(auth: Client) {
  return SignOut.make().effect.pipe(Effect.provide(signOutLayer(auth)))
}

const readOptions = {
  query: { disableCookieCache: true, disableRefresh: true },
  fetchOptions: {
    signal: expect.any(AbortSignal),
    throw: false,
    onResponse: expect.any(globalThis.Function)
  }
}
const writeOptions = {
  disableRedirect: true,
  fetchOptions: { signal: expect.any(AbortSignal), throw: false }
}

test.each([
  ["a matching session", signedIn, "signedIn"],
  ["no session", anonymous, "anonymous"],
  ["a mismatched user", mismatched, "unavailable"],
  ["a provider error", providerError, "unavailable"],
  ["a network failure", offline, "unavailable"]
] as const)("session status: %s", async (_, response, status) => {
  const auth = client()
  auth.getSession.mockImplementation((options) =>
    typeof response === "function"
      ? response()
      : sessionReply(options, response)
  )

  expect(await Effect.runPromise(readStatus(auth))).toBe(status)
  expect(auth.getSession.mock.calls).toStrictEqual([[readOptions]])
  expect(auth.signOut).not.toHaveBeenCalled()
})

test("sign-out requires a successful mutation followed by an uncached anonymous read", async () => {
  const auth = client()
  const acknowledgement = Promise.withResolvers<typeof signedOut>()
  const requested = Promise.withResolvers<true>()
  auth.signOut.mockImplementation(() => {
    requested.resolve(true)
    return acknowledgement.promise
  })
  const result = Effect.runPromise(signOut(auth))

  await requested.promise
  expect(auth.getSession).not.toHaveBeenCalled()
  acknowledgement.resolve(signedOut)

  expect(await result).toBe("signedOut")
  expect(auth.signOut.mock.calls).toStrictEqual([[writeOptions]])
  expect(auth.getSession.mock.calls).toStrictEqual([[readOptions]])
  expect(auth.getSession.mock.calls[0]?.[0].fetchOptions.signal).toBe(
    auth.signOut.mock.calls[0]?.[0].fetchOptions.signal
  )
})

test.each([
  ["negative acknowledgement", refused],
  ["provider error", providerError],
  ["network failure", offline]
] as const)("sign-out does not verify after %s", async (_, response) => {
  const auth = client()
  if (typeof response === "function") {
    auth.signOut.mockImplementation(response)
  } else {
    auth.signOut.mockResolvedValue(response)
  }

  expect(await Effect.runPromise(signOut(auth))).toBe("unconfirmed")
  expect(auth.signOut.mock.calls).toStrictEqual([[writeOptions]])
  expect(auth.getSession).not.toHaveBeenCalled()
})

test.each([
  ["session remains", signedIn],
  ["mismatched user", mismatched],
  ["provider error", providerError],
  ["network failure", offline]
] as const)(
  "sign-out remains unconfirmed if verification reports %s",
  async (_, response) => {
    const auth = client()
    if (typeof response === "function") {
      auth.getSession.mockImplementation(response)
    } else {
      auth.getSession.mockResolvedValue(response)
    }

    expect(await Effect.runPromise(signOut(auth))).toBe("unconfirmed")
    expect(auth.signOut.mock.calls).toStrictEqual([[writeOptions]])
    expect(auth.getSession.mock.calls).toStrictEqual([[readOptions]])
  }
)

test.each(["status", "mutation", "verification"] as const)(
  "abort interrupts the %s request even if the provider still fulfills it",
  async (stage) => {
    const auth = client()
    const started = Promise.withResolvers<AbortSignal>()
    const released = Promise.withResolvers<true>()
    if (stage === "mutation") {
      auth.signOut.mockImplementation(async ({ fetchOptions }) => {
        started.resolve(fetchOptions.signal)
        await released.promise
        return signedOut
      })
    } else {
      auth.getSession.mockImplementation(async (options) => {
        started.resolve(options.fetchOptions.signal)
        await released.promise
        return sessionReply(options, anonymous)
      })
    }

    const controller = new AbortController()
    const command = stage === "status" ? readStatus(auth) : signOut(auth)
    const result = Effect.runPromiseExit(command, { signal: controller.signal })
    const requestSignal = await started.promise

    controller.abort()

    expect(requestSignal.aborted).toBe(true)
    const exit = await result
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(
      true
    )
    released.resolve(true)
    await released.promise
    await Promise.resolve()
    expect(auth.getSession.mock.calls).toStrictEqual(
      stage === "mutation" ? [] : [[readOptions]]
    )
    expect(auth.signOut.mock.calls).toStrictEqual(
      stage === "status" ? [] : [[writeOptions]]
    )
  }
)
