import { getAuthCallbackURL, getSafeRedirectTo } from "@better-auth-ui/core"
import {
  signInSsoOptions,
  setSsoFallbackEmail,
  type SsoAuthClient
} from "@better-auth-ui/core/plugins/sso"
import { withCaptcha, type CaptchaTake } from "@better-auth-ui/effect-ui"
import { QueryClient } from "@tanstack/query-core"
import { Schema } from "effect"

export type SsoNavigation = {
  readonly origin: string
  readonly redirectTo: string
  readonly providerOrigins: readonly string[]
  readonly navigate: (url: string) => void
}

const isRedirect = Schema.is(
  Schema.Struct({ redirect: Schema.Literal(true), url: Schema.String })
)
const missingProvider = Schema.is(
  Schema.Struct({ status: Schema.Literal(404) })
)

export async function discoverSso(
  client: SsoAuthClient,
  {
    email,
    origin,
    redirectTo,
    providerOrigins,
    navigate,
    signal
  }: SsoNavigation & { readonly email: string; readonly signal: AbortSignal },
  take?: CaptchaTake
) {
  setSsoFallbackEmail("")
  const target = getSafeRedirectTo(redirectTo, origin)
  const callbackURL = getAuthCallbackURL(
    origin,
    target.startsWith("//") ? "/" : target
  )
  const { mutationFn } = signInSsoOptions(client)
  if (!mutationFn) return "failed"
  let result: unknown
  try {
    result = await withCaptcha(
      take,
      {
        email,
        callbackURL,
        fetchOptions: {
          signal,
          redirect: "error" as const,
          cache: "no-store" as const
        }
      },
      (input) =>
        mutationFn(input, { client: new QueryClient(), meta: undefined })
    )
  } catch (error) {
    if (signal.aborted || !missingProvider(error)) return "failed"
    setSsoFallbackEmail(email)
    return "fallback"
  }
  if (signal.aborted || !isRedirect(result)) return "failed"
  const url = URL.parse(result.url)
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    !providerOrigins.includes(url.origin)
  )
    return "failed"
  navigate(url.href)
  return "redirected"
}
