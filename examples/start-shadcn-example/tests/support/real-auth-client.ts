import { emailOTPClient } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"
import { commands } from "vitest/browser"
import { AUTH_ORIGIN } from "./auth-protocol"

// Sends each request to the real Better Auth server in the Vitest Node
// process. That server keeps the cookies, so the client sends none itself.
async function authFetch(input: RequestInfo | URL, init?: RequestInit) {
  const request = new Request(input, init)
  const response = await commands.authFetch({
    url: request.url,
    method: request.method,
    headers: [...request.headers],
    body: request.body ? await request.text() : null
  })
  return new Response(response.body || null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  })
}

export function createRealAuthClient() {
  return createAuthClient({
    baseURL: AUTH_ORIGIN,
    fetchOptions: { customFetchImpl: authFetch },
    plugins: [emailOTPClient()]
  })
}
