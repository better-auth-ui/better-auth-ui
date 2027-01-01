import "@testing-library/jest-dom/vitest"
import { authQueryKeys } from "@better-auth-ui/core"
import { useAuth } from "@better-auth-ui/solid"
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { QueryClient } from "@tanstack/solid-query"
import { createAuthClient } from "better-auth/solid"
import { afterEach, expect, it, vi } from "vitest"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { Toaster } from "../src/components/ui/sonner"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it("provides the configured client and shows a failed query once", async () => {
  const authClient = createAuthClient({ baseURL: window.location.origin })
  const client = new QueryClient()
  const message = "Could not load your account. Try again."
  const failure = new TypeError("Network unavailable")
  const onError = vi.fn<() => void>()
  client.getQueryCache().config.onError = onError
  function Child() {
    const auth = useAuth()
    expect(auth.authClient).toBe(authClient)
    return <span>Profile</span>
  }
  const view = render(() => (
    <AuthProvider
      authClient={authClient}
      queryClient={client}
      localization={{ errors: { generic: message } }}
    >
      {() => (
        <>
          <Child />
          <Toaster />
        </>
      )}
    </AuthProvider>
  ))
  expect(screen.getByText("Profile")).toBeVisible()

  await expect(
    client.fetchQuery({
      queryKey: authQueryKeys.listSessions("ada"),
      queryFn: vi.fn<() => Promise<never>>().mockRejectedValue(failure),
      retry: false
    })
  ).rejects.toBe(failure)
  await waitFor(() => {
    expect(screen.getByText(message)).toBeVisible()
  })
  expect(onError).toHaveBeenCalledTimes(1)
  view.unmount()
  expect(client.getQueryCache().config.onError).toBe(onError)
  client.clear()
})
