import {
  parseOAuthAuthorizationRequest,
  sanitizeOAuthClientUrl,
  type OAuthAuthorizationRequest,
  type OAuthConsentParams,
  type OAuthContinueParams,
  type OAuthProviderPluginOptions,
  type PublicOAuthClientData
} from "@better-auth-ui/core/plugins/oauth-provider"

export type OAuthAccount = {
  readonly id: string
  readonly name?: string
  readonly email: string
  readonly image?: string | null
}

export type OAuthResult = {
  readonly redirect?: boolean
  readonly url?: string | null
}

type VerifiedClient = Pick<
  NonNullable<PublicOAuthClientData>,
  "client_name" | "logo_uri" | "policy_uri" | "tos_uri"
>

export type OAuthRequestOptions = Pick<
  OAuthProviderPluginOptions,
  "localization" | "scopeMetadata"
> & {
  readonly oauthQuery: string
  readonly provider: {
    session: (signal: AbortSignal) => Promise<OAuthAccount | null>
    verify: (
      input: { client_id: string; oauth_query: string },
      signal: AbortSignal
    ) => Promise<VerifiedClient | null>
    accounts: (signal: AbortSignal) => Promise<readonly OAuthAccount[]>
    activate: (id: string, signal: AbortSignal) => Promise<void>
    consent: (
      input: OAuthConsentParams,
      signal: AbortSignal
    ) => Promise<OAuthResult>
    continue: (
      input: OAuthContinueParams,
      signal: AbortSignal
    ) => Promise<OAuthResult>
  }
  readonly host: {
    readonly allowedRedirectOrigins: readonly string[]
    navigate: (url: string) => void
  }
}

export async function verify(
  options: OAuthRequestOptions,
  signal: AbortSignal
): Promise<{ client: VerifiedClient; request: OAuthAuthorizationRequest }> {
  const request = parseOAuthAuthorizationRequest(options.oauthQuery)
  const ids = new URLSearchParams(options.oauthQuery).getAll("client_id")
  if (!request.clientId || ids.length !== 1 || ids[0] !== request.clientId)
    throw new Error("Invalid request")
  const client = await options.provider.verify(
    { client_id: request.clientId, oauth_query: options.oauthQuery },
    signal
  )
  if (!client) throw new Error("Invalid request")
  return { client, request }
}

export function follow(result: OAuthResult, host: OAuthRequestOptions["host"]) {
  if (result.redirect !== true) return
  const safe = sanitizeOAuthClientUrl(result.url)
  if (!safe) throw new Error("Invalid redirect")
  const url = new URL(safe)
  if (
    url.username ||
    url.password ||
    !host.allowedRedirectOrigins.includes(url.origin)
  )
    throw new Error("Invalid redirect")
  host.navigate(url.href)
}
