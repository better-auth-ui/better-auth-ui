import { useAuth } from "@better-auth-ui/solid"
import { QueryClient } from "@tanstack/solid-query"
import { createAuthClient } from "better-auth/solid"
import { renderToString } from "solid-js/web"
import { expect, it } from "vitest"
import { AuthProvider } from "../src/components/auth/auth-provider"

it("gives a server-rendered child the configured auth client", () => {
  const authClient = createAuthClient({ baseURL: "http://localhost:5173" })
  const client = new QueryClient()
  function Child() {
    const auth = useAuth()
    expect(auth.authClient).toBe(authClient)
    return <span>Profile</span>
  }

  const html = renderToString(() => (
    <AuthProvider authClient={authClient} queryClient={client}>
      {() => <Child />}
    </AuthProvider>
  ))
  expect(html).toContain("Profile")
  client.clear()
})
