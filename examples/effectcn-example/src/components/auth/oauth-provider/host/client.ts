import { oauthProviderClient } from "@better-auth/oauth-provider/client"
import {
  createAuthClient,
  type BetterAuthClientOptions
} from "better-auth/client"
import { multiSessionClient } from "better-auth/client/plugins"
import type { OAuthRequestOptions } from "../consent/contract"
import type { AuthorizedApplicationsHost } from "../management"

const redirectSafeClients = new WeakSet<OAuthProviderUiClient>()

export function isRedirectSafeClient(client: OAuthProviderUiClient) {
  return redirectSafeClients.has(client)
}

/** Leave navigation to the view, after its redirect-origin check. */
export function createOAuthProviderUiClient(
  options: Pick<
    BetterAuthClientOptions,
    "baseURL" | "basePath" | "fetchOptions"
  > = {}
): OAuthProviderUiClient {
  const client = createAuthClient<OAuthUiClientOptions>({
    ...options,
    fetchOptions: { ...options.fetchOptions, redirect: "error" },
    disableDefaultFetchPlugins: true,
    plugins: [oauthProviderClient(), multiSessionClient()]
  })
  redirectSafeClients.add(client)
  return client
}

type OAuthUiClientOptions = Pick<
  BetterAuthClientOptions,
  "baseURL" | "basePath" | "fetchOptions" | "disableDefaultFetchPlugins"
> & {
  plugins: [
    ReturnType<typeof oauthProviderClient>,
    ReturnType<typeof multiSessionClient>
  ]
}

export type OAuthProviderUiClient = ReturnType<
  typeof createAuthClient<OAuthUiClientOptions>
>

function account({
  session,
  user
}: {
  session: { id: string }
  user: { name: string; email: string; image?: string | null | undefined }
}) {
  return {
    id: session.id,
    name: user.name,
    email: user.email,
    image: user.image ?? null
  }
}

export function requestProvider(
  client: OAuthProviderUiClient
): OAuthRequestOptions["provider"] {
  const sessions = (signal: AbortSignal) =>
    client.multiSession.listDeviceSessions({
      fetchOptions: { signal, throw: true }
    })
  return {
    async session(signal) {
      const current = await client.getSession({
        fetchOptions: { signal, throw: true }
      })
      return current ? account(current) : null
    },
    verify: (input, signal) =>
      client.oauth2.publicClientPrelogin({
        ...input,
        fetchOptions: { signal, throw: true }
      }),
    async accounts(signal) {
      return (await sessions(signal)).map((session) => account(session))
    },
    async activate(id, signal) {
      const selected = (await sessions(signal)).find((s) => s.session.id === id)
      if (!selected) {
        throw new Error("Session unavailable")
      }
      await client.multiSession.setActive({
        sessionToken: selected.session.token,
        fetchOptions: { signal, throw: true }
      })
    },
    consent: (input, signal) =>
      client.oauth2.consent({
        ...input,
        fetchOptions: { signal, throw: true }
      }),
    continue: (input, signal) =>
      client.oauth2.continue({
        ...input,
        fetchOptions: { signal, throw: true }
      })
  }
}

export function applicationsHost(
  client: OAuthProviderUiClient
): AuthorizedApplicationsHost {
  return {
    listConsents: (signal) =>
      client.oauth2.getConsents({ fetchOptions: { signal, throw: true } }),
    publicClient: (id, signal) =>
      client.oauth2.publicClient({
        query: { client_id: id },
        fetchOptions: { signal, throw: true }
      }),
    async deleteConsent(id) {
      await client.oauth2.deleteConsent({ id, fetchOptions: { throw: true } })
    }
  }
}
