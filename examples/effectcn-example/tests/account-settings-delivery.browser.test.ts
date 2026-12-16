import { request } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each(["missing", "offline", "delivered"] as const)(
  "acknowledges a new email code only after private delivery (%s)",
  async (delivery) => {
    const mailbox: string[] = []
    const site = await startExampleSite({
      port: await availablePort(),
      database: "fixture",
      dev: false,
      inspect: false,
      ...(delivery !== "missing" && {
        captureAccountEmailChangeOtp: ({ code }: { readonly code: string }) => {
          if (delivery === "offline")
            throw new Error("Fixture mailbox unavailable")
          mailbox.push(code)
        }
      })
    })
    try {
      const client = await request.newContext({
        baseURL: site.origin,
        extraHTTPHeaders: { Origin: site.origin }
      })
      try {
        expect(
          (
            await client.post("/api/auth/sign-in/username", {
              data: { username: "fixture.account", password: fixture.password }
            })
          ).status()
        ).toBe(200)
        const api = "/api/auth/account-settings"
        const before = await (await client.get(api)).json()
        const newEmail = "local-delivery@example.test"
        const reply = await client.post(`${api}/email/request`, {
          data: { newEmail }
        })
        const delivered = delivery === "delivered"

        expect(delivered ? reply.status() : reply.ok()).toBe(
          delivered ? 200 : false
        )
        expect(await reply.json()).toStrictEqual(
          delivered
            ? { confirmed: true }
            : { error: "Account settings request not confirmed" }
        )
        expect(mailbox).toHaveLength(delivered ? 1 : 0)
        const complete = delivered
          ? await client.post(`${api}/email/confirm`, {
              data: { newEmail, otp: mailbox[0] }
            })
          : undefined
        expect(complete?.status()).toBe(delivered ? 200 : undefined)
        expect(await complete?.json()).toStrictEqual(
          delivered ? { confirmed: true } : undefined
        )
        const changed = expect.objectContaining({
          profile: expect.objectContaining({ email: newEmail })
        })
        expect(await (await client.get(api)).json()).toStrictEqual(
          delivered ? changed : before
        )
      } finally {
        await client.dispose()
      }
    } finally {
      await site.close()
    }
  }
)
