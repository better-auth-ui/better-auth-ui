import { QueryClient } from "@tanstack/query-core"
import { describe, expect, it, vi } from "vitest"
import { authQueryKeys } from "../src/lib/auth-query-keys"
import {
  type OAuthPopupAuthClient,
  signInOAuthPopupOptions
} from "../src/mutations/sign-in-oauth-popup-mutation"

describe("popup sign-in session refresh", () => {
  it("refreshes an inactive signed-out cache before success callbacks run", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } }
    })
    client.setQueryData(authQueryKeys.session, null)
    const session = { user: { id: "user-1" }, session: { id: "session-1" } }
    const authClient = {
      signIn: {
        popup: vi.fn<
          () => Promise<{ data: { success: boolean }; error: null }>
        >(() => Promise.resolve({ data: { success: true }, error: null }))
      },
      getSession: vi.fn<
        () => Promise<{ user: { id: string }; session: { id: string } }>
      >(() => Promise.resolve(session))
    } as unknown as OAuthPopupAuthClient
    const onSuccess = vi.fn<() => void>(() => {
      expect(client.getQueryData(authQueryKeys.session)).toStrictEqual(session)
    })
    const mutation = client.getMutationCache().build(client, {
      ...signInOAuthPopupOptions(authClient),
      onSuccess
    })

    await mutation.execute({ provider: "github" })

    expect(authClient.getSession).toHaveBeenCalledOnce()
    expect(onSuccess).toHaveBeenCalledOnce()
    client.clear()
  })

  it("cancels an in-flight pre-login session request", async () => {
    const client = new QueryClient()
    let resolveOldSession!: (value: null) => void
    let oldSignal!: AbortSignal
    const oldRequest = client
      .fetchQuery({
        queryKey: authQueryKeys.session,
        queryFn: ({ signal }) => {
          oldSignal = signal
          return new Promise<null>((resolve) => {
            resolveOldSession = resolve
          })
        }
      })
      .catch(() => undefined)
    const session = { user: { id: "user-1" }, session: { id: "session-1" } }
    const authClient = {
      signIn: {
        popup: () => Promise.resolve({ data: { success: true }, error: null })
      },
      getSession: () => Promise.resolve(session)
    } as unknown as OAuthPopupAuthClient
    const mutation = client
      .getMutationCache()
      .build(client, signInOAuthPopupOptions(authClient))

    await mutation.execute({ provider: "github" })
    resolveOldSession(null)
    await oldRequest

    expect(oldSignal.aborted).toBe(true)
    expect(client.getQueryData(authQueryKeys.session)).toStrictEqual(session)
    client.clear()
  })

  it("does not report success when the session refresh fails", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    })
    const error = new Error("Session refresh failed")
    const authClient = {
      signIn: {
        popup: () => Promise.resolve({ data: { success: true }, error: null })
      },
      getSession: () => {
        return Promise.reject(error)
      }
    } as unknown as OAuthPopupAuthClient
    const onSuccess = vi.fn<(...args: unknown[]) => unknown>()
    const mutation = client.getMutationCache().build(client, {
      ...signInOAuthPopupOptions(authClient),
      onSuccess
    })

    await expect(mutation.execute({ provider: "github" })).rejects.toBe(error)
    expect(onSuccess).not.toHaveBeenCalled()
    client.clear()
  })
})
