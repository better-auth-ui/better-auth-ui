import { Schema } from "effect"
import { expect, it, vi } from "vitest"
import { fixture, startExample } from "../server/example"

const options = {
  port: 0,
  database: "fixture",
  renderAuthDocument: () => Promise.resolve('<main id="app"></main>')
} as const
const endpoint = "/api/auth/device"

const decode = Schema.decodeUnknownSync(
  Schema.Struct({ user_code: Schema.String, expires_in: Schema.Number })
)

export function deviceAuthorizationTests() {
  it("keeps device routes disabled unless configured", async () => {
    const app = await startExample(options)
    try {
      for (const path of ["/auth/device", endpoint, `${endpoint}/code`])
        expect((await fetch(app.origin + path)).status).toBe(404)
    } finally {
      await app.close()
    }
  })

  it.each(["sign-in", "two-factor", "../bad", "redirect", ""])(
    "rejects conflicting or invalid segment %s",
    async (path) => {
      await expect(
        startExample({ ...options, deviceAuthorization: { path } }).then(
          (site) => site.close()
        )
      ).rejects.toThrow("Invalid device authorization")
    }
  )

  it("requires an authenticated claimant and rejects replay, expiry and foreign requests", async () => {
    const app = await startExample({ ...options, deviceAuthorization: {} })
    const call = (
      path: string,
      body?: object,
      cookie = "",
      origin = app.origin
    ) =>
      fetch(app.origin + path, {
        headers: { origin, cookie, "Content-Type": "application/json" },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      })
    try {
      const page = await call("/auth/device")
      expect(page.status).toBe(200)
      expect(page.headers.get("referrer-policy")).toBe("no-referrer")
      for (const suffix of [
        "/",
        "?user_code=ABC&user_code=ABC",
        "?redirectTo=/",
        "?user_code=ABCDE1234567"
      ])
        expect((await call(`/auth/device${suffix}`)).status).toBe(404)
      const issue = await call(`${endpoint}/code`, {
        client_id: "effectcn-local"
      })
      expect(issue.status).toBe(200)
      const { user_code: userCode } = decode(await issue.json())
      const query = `${endpoint}?user_code=${userCode}`
      const signIn = await call("/api/auth/sign-in/email", {
        email: fixture.email,
        password: fixture.password
      })
      const cookie = signIn.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ")
      expect((await call(`${endpoint}/approve`, { userCode })).ok).toBe(false)
      expect(
        (await call(query, undefined, cookie, "https://foreign.invalid")).status
      ).toBe(403)
      expect((await call(query, undefined, cookie)).status).toBe(200)
      expect(
        (
          await call(
            `${endpoint}/approve`,
            { userCode },
            cookie,
            "https://foreign.invalid"
          )
        ).status
      ).toBe(403)
      expect((await call(`${endpoint}/deny`, { userCode }, cookie)).ok).toBe(
        true
      )
      expect((await call(`${endpoint}/approve`, { userCode }, cookie)).ok).toBe(
        false
      )
      const next = decode(
        await (
          await call(`${endpoint}/code`, { client_id: "effectcn-local" })
        ).json()
      )
      expect(
        (
          await call(
            `${endpoint}?user_code=${next.user_code}`,
            undefined,
            cookie
          )
        ).ok
      ).toBe(true)
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.advanceTimersByTime((next.expires_in + 1) * 1000)
      expect(
        (
          await call(
            `${endpoint}/approve`,
            { userCode: next.user_code },
            cookie
          )
        ).status
      ).toBe(400)
    } finally {
      vi.useRealTimers()
      await app.close()
    }
  })
}
