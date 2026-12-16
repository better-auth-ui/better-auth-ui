import { createAuthClient } from "better-auth/client"
import { Array, Effect } from "effect"
import { expect, test } from "vitest"
import { SendVerificationEmail, sendVerificationEmailLayer } from "../src"

const email = "verification@example.test"
const user = { id: "fixture-user", email, emailVerified: false }
const session = { id: "fixture-session", userId: user.id }
const signedIn = { session, user }
const read = "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const send = "/api/auth/send-verification-email"

type Reply = () => Response

const json =
  (payload: unknown, status = 200): Reply =>
  () =>
    Response.json(payload, { status })

const unavailable = json({ message: "synthetic failure" }, 503)

function fixture(...replies: Reply[]) {
  const requests: { path: string; init?: RequestInit | undefined }[] = []
  const client = createAuthClient({
    baseURL: "https://auth.example.test",
    fetchOptions: {
      retry: 1,
      customFetchImpl(input, init) {
        const url = new URL(
          input instanceof globalThis.Request ? input.url : input
        )
        requests.push({ path: url.pathname + url.search, init })
        const reply = replies[requests.length - 1]
        return reply
          ? Promise.resolve(reply())
          : Promise.reject(new Error("Unexpected synthetic request"))
      }
    }
  })
  return {
    run: () =>
      Effect.runPromise(
        SendVerificationEmail.make().effect.pipe(
          Effect.provide(sendVerificationEmailLayer(client))
        )
      ),
    check(...paths: string[]) {
      expect(
        Array.map(requests, ({ path, init }) => [path, init?.method])
      ).toStrictEqual(
        Array.map(paths, (path) => [path, path === read ? "GET" : "POST"])
      )
      for (const { path, init } of requests) {
        expect(init?.redirect).toBe("error")
        expect(init?.cache).toBe("no-store")
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        let body: unknown = init?.body ?? undefined
        if (path === send) {
          if (typeof body !== "string") {
            throw new TypeError("Expected a JSON request body")
          }
          body = JSON.parse(body)
        }
        expect(body).toStrictEqual(path === send ? { email } : undefined)
      }
    }
  }
}

test.each([
  ["positive acknowledgement", json({ status: true }), "acknowledged"],
  ["negative acknowledgement", json({ status: false }), "unconfirmed"],
  ["ambiguous acknowledgement", json({ success: true }), "unconfirmed"],
  ["empty response", () => new Response(""), "unconfirmed"],
  ["provider failure", unavailable, "unconfirmed"],
  [
    "provider redirect",
    json({ status: true, redirect: true, url: "/" }),
    "unconfirmed"
  ]
] as const)(
  "link request: %s is not proof of ownership",
  async (_, reply, outcome) => {
    const f = fixture(json(signedIn), reply)
    expect(await f.run()).toBe(outcome)
    f.check(read, send)
  }
)

test.each([
  ["anonymous", json(null)],
  ["unavailable", unavailable],
  ["missing session ID", json({ user, session: { userId: user.id } })],
  [
    "different account",
    json({ user, session: { ...session, userId: "other" } })
  ],
  ["blank address", json({ session, user: { ...user, email: " " } })],
  [
    "verification already confirmed",
    json({ session, user: { ...user, emailVerified: true } })
  ],
  [
    "verification status unavailable",
    json({ session, user: { id: user.id, email } })
  ]
] as const)("link request: %s does not write", async (_, reply) => {
  const f = fixture(reply)
  expect(await f.run()).toBe("unconfirmed")
  f.check(read)
})
