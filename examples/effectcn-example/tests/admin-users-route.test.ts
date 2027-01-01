import { expect, test } from "vitest"
import { startExample } from "../server/example.ts"

const signIn = "/auth/sign-in?returnTo=%2Fadmin%2Fusers"

test("the app-owned admin users route requires a session before rendering", async () => {
  const server = await startExample({ port: 0, database: "fixture" })
  try {
    const response = await fetch(`${server.origin}/admin/users`, {
      redirect: "manual"
    })
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(signIn)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.text()).toBe("")
  } finally {
    await server.close()
  }
})
