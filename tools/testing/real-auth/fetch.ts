// Browser side of the real auth test server (see ./backend.ts). Spread
// `realAuthClientOptions` into the framework's `createAuthClient` and add
// the client plugins the test needs.
import { commands } from "vitest/browser"
import { AUTH_ORIGIN } from "./protocol"

// Sends each request to the real Better Auth server in the Vitest Node
// process. That server keeps the cookies, so the client sends none itself.
async function realAuthFetch(input: RequestInfo | URL, init?: RequestInit) {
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

export const realAuthClientOptions = {
  baseURL: AUTH_ORIGIN,
  fetchOptions: { customFetchImpl: realAuthFetch }
}
