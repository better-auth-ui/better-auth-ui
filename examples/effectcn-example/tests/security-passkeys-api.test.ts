import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { handleFixturePasskeys } from "../server/security-passkeys.ts"
import { availablePort } from "./fixtures/account-settings-port"

const prefix = "/api/auth/passkey"

async function assertResponse(
  response: Response,
  status: number,
  body: unknown
) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(await response.json()).toStrictEqual(body)
}

test("only exposes passkey authentication and management on the opted-in local Security fixture", async () => {
  const off = await startExample({ port: 0, database: "fixture" })
  try {
    expect(
      (await fetch(`${off.origin}${prefix}/list-user-passkeys`)).status
    ).toBe(404)
    expect(
      (await fetch(`${off.origin}${prefix}/generate-authenticate-options`))
        .status
    ).toBe(404)
  } finally {
    await off.close()
  }

  const port = await availablePort()
  const authOrigin = `http://localhost:${port}`
  const site = await startExample({
    port,
    publicOrigin: authOrigin,
    database: "fixture",
    enableSecuritySettings: true,
    renderSecurityDocument: () => Promise.resolve('<main id="app"></main>')
  })
  try {
    await assertResponse(
      await fetch(`${site.origin}${prefix}/list-user-passkeys`),
      401,
      { code: "UNAUTHORIZED" }
    )
    const options = await fetch(
      `${site.origin}${prefix}/generate-authenticate-options`
    )
    expect(options.status).toBe(200)
    expect(options.headers.get("Cache-Control")).toBe("no-store")
    expect(options.headers.has("Set-Cookie")).toBe(true)
    expect(await options.json()).toMatchObject({
      rpId: "localhost",
      challenge: expect.any(String)
    })
    const login = await fetch(`${site.origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { Origin: authOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ email: fixture.email, password: fixture.password })
    })
    expect(login.status).toBe(200)
    const Cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0])
      .join("; ")
    const list = () =>
      fetch(`${site.origin}${prefix}/list-user-passkeys`, {
        headers: { Cookie }
      })
    await assertResponse(await list(), 200, [])
    await assertResponse(
      await fetch(`${site.origin}${prefix}/update-passkey`, {
        method: "POST",
        headers: {
          Cookie,
          Origin: authOrigin,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ id: "synthetic-passkey", name: "  " })
      }),
      400,
      { code: "BAD_REQUEST" }
    )
    await assertResponse(await list(), 200, [])
  } finally {
    await site.close()
  }
})

test("verification projects only matching provider-issued identities and forwards the session cookie", async () => {
  const origin = "http://localhost:3131"
  const target = `${prefix}/verify-authentication`
  const verify = (userId: string) =>
    handleFixturePasskeys(
      new Request(`${origin}${target}`, {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: "fixture=local",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ response: {} })
      }),
      {
        authOrigin: origin,
        requestOrigin: origin,
        target,
        dispatch: () =>
          Promise.resolve(
            Response.json(
              {
                session: { id: "session-id", userId, token: "unused" },
                user: { id: "user-id", name: "unused" }
              },
              { headers: { "Set-Cookie": "fixture=session; HttpOnly" } }
            )
          )
      }
    )
  const response = await verify("user-id")
  expect(response.status).toBe(200)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.getSetCookie()).toStrictEqual([
    "fixture=session; HttpOnly"
  ])
  expect(await response.json()).toStrictEqual({
    session: { id: "session-id", userId: "user-id" },
    user: { id: "user-id" }
  })
  await assertResponse(await verify("different-id"), 503, {
    code: "UNAVAILABLE"
  })
})

test("projects passkey metadata, not the rest of a provider list row (mocked provider)", async () => {
  const origin = "http://localhost:3131"
  const target = `${prefix}/list-user-passkeys`
  const request = new Request(`${origin}${target}`, {
    headers: { Cookie: "fixture=local" }
  })
  const row = {
    id: "fixture-device",
    name: null,
    createdAt: "2026-07-01T00:00:00.000Z"
  }
  const response = await handleFixturePasskeys(request, {
    authOrigin: origin,
    requestOrigin: origin,
    target,
    dispatch: () =>
      Promise.resolve(
        Response.json([{ ...row, credentialID: "synthetic", counter: 0 }])
      )
  })
  expect(response.status).toBe(200)
  await assertResponse(response, 200, [row])
})
