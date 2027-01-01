import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { expect, it, vi } from "vitest"
import { deleteAccountPath } from "../src/components/auth/security-delete-account/contract.ts"
import { launcherDelete } from "../server/launcher-delete.ts"
import { neonOptions } from "../server/neon-auth.ts"

const origin = "http://localhost:3000"
const password = "synthetic-password"
const email = "alice@example.test"

async function setup(method: "credential" | "passwordless") {
  let message = ""
  const auth = betterAuth({
    ...neonOptions({}, ({ text }) => {
      message = text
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
  const headers = { origin, "content-type": "application/json" }
  const credential = method === "credential"
  const signIn = await auth.handler(
    new Request(
      `${origin}/api/auth/${credential ? "sign-up/email" : "sign-in/magic-link"}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(
          credential ? { name: "Alice", email, password } : { email }
        )
      }
    )
  )
  expect(signIn.status).toBe(200)
  const link =
    /http:\/\/localhost:3000\/api\/auth\/magic-link\/verify\?\S+/u.exec(
      message
    )?.[0]
  const session = credential
    ? signIn
    : await auth.handler(new Request(link ?? ""))
  const cookie = session.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")
  expect(cookie).toContain("session_token=")

  async function send(
    body?: object,
    overrides: Record<string, string> = {},
    path = deleteAccountPath
  ) {
    const request = new Request(origin + path, {
      headers: { ...headers, cookie, ...overrides },
      ...(body && { method: "POST", body: JSON.stringify(body) })
    })
    const response =
      (await launcherDelete(request, auth.handler)) ??
      (await auth.handler(request))
    return response
  }
  return send
}

async function rejected(reply: Response, status: number, reason?: string) {
  expect(reply.status).toBe(status)
  expect(await reply.json()).toStrictEqual({
    confirmed: false,
    ...(reason && { reason })
  })
  expect(reply.headers.getSetCookie()).toStrictEqual([])
}

async function confirmed(reply: Response) {
  expect(reply.status).toBe(200)
  expect(await reply.json()).toStrictEqual({ confirmed: true })
  expect(reply.headers.get("cache-control")).toBe("no-store")
  expect(reply.headers.getSetCookie()).toContainEqual(
    expect.stringMatching(/session_token=;.*Max-Age=0/iu)
  )
}

it("requires a same-origin session and the credential password before deleting", async () => {
  const send = await setup("credential")
  await rejected(await send({}, { cookie: "" }), 401)
  await rejected(await send({}, {}, "/api/auth/delete-user"), 404)
  await rejected(
    await send({ password }, { origin: "https://other.example" }),
    403
  )
  await rejected(
    await send({ password }, { "sec-fetch-site": "same-site" }),
    403
  )
  await rejected(await send({ password, userId: "other" }), 400)
  await rejected(await send({}), 400)
  await rejected(await send({ password: "not-the-password" }), 400)
  expect(await (await send()).json()).toStrictEqual({ needsPassword: true })
  await confirmed(await send({ password }))
  await rejected(await send(), 401)
})

it("accepts only a fresh passwordless session without a password", async () => {
  const send = await setup("passwordless")
  expect(await (await send()).json()).toStrictEqual({ needsPassword: false })
  await rejected(await send({ password }), 400)
  await confirmed(await send({}))
  await rejected(await send(), 401)
})

it("keeps stale passwordless accounts and requests reauthentication", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    const send = await setup("passwordless")
    vi.advanceTimersByTime(86_400_000)
    await rejected(await send({}), 403, "reauthentication-required")
    expect(await (await send()).json()).toStrictEqual({ needsPassword: false })
  } finally {
    vi.useRealTimers()
  }
})
