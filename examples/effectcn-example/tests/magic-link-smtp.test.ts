import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { startLocalSmtp } from "./fixtures/local-smtp/inbox.ts"

await test("reads the MIME delivered for this recipient and only returns its local verification URL", async () => {
  const inbox = await startLocalSmtp()
  const origin = "http://127.0.0.1:3000"
  const url = `${origin}/api/auth/magic-link/verify?token=${randomUUID()}&callbackURL=%2Fauth%2Fredirect`
  try {
    await assert.rejects(inbox.receive({ email: "another@example.test", url }))
    await assert.rejects(inbox.receive({ email: "outside@example.org", url }))
    await inbox.receive({ email: inbox.email, url })
    assert.ok((await inbox.readLink(origin)) === url, "delivered URL mismatch")
  } finally {
    await inbox.close()
  }
})

for (const target of [
  "https://example.invalid/api/auth/magic-link/verify?token=safe-test",
  "http://127.0.0.1:3000/api/auth/magic-link/verify?token=safe-test&callbackURL=%2F%2Fexample.invalid"
]) {
  await test("does not release an off-origin verification or redirect URL", async () => {
    const inbox = await startLocalSmtp()
    try {
      await inbox.receive({ email: inbox.email, url: target })
      await assert.rejects(inbox.readLink("http://127.0.0.1:3000"), {
        message: "Unexpected fixture verification URL"
      })
    } finally {
      await inbox.close()
    }
  })
}
