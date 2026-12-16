import { Array, Option } from "effect"
import { readInvitationSignInReturn } from "./invitation-auth-route.ts"
import { baseAuthViewPaths } from "./organization-route-config.ts"
import { publicSignInPath as signInPath } from "./public-navigation-meta.ts"

export const authRedirectPath = `/auth/${baseAuthViewPaths.redirect}`
export const fixtureContinuationMeta = {
  name: "effect-ui-fixture-continuation",
  content: "enabled"
} as const

const accountPath = "/settings/account"
const securityPath = "/settings/security"

export const twoFactorDestinationPaths = {
  account: accountPath,
  security: securityPath
} as const

export type TwoFactorDestination = keyof typeof twoFactorDestinationPaths

function onlyParam(url: URL, name: string) {
  const values = url.searchParams.getAll(name)

  return values.length === 1 ? Array.head(values) : Option.none()
}

// This allowlist belongs to the disposable example, not the installed UI.
function localPath(
  value: string,
  { origin, path }: { readonly origin: string; readonly path: string }
) {
  if (!value) {
    return Option.none()
  }

  return Option.fromNullOr(URL.parse(value, origin)).pipe(
    Option.filter(
      (url) =>
        url.origin === origin &&
        url.pathname === path &&
        !url.username &&
        !url.password
    )
  )
}

function destination(url: URL) {
  return onlyParam(url, "next").pipe(
    Option.flatMap((value) =>
      value === securityPath
        ? Option.some(new URL(value, url.origin))
        : localPath(value, { origin: url.origin, path: accountPath })
    ),
    Option.match({
      onNone: () => accountPath,
      onSome: (allowed) => allowed.pathname + allowed.search + allowed.hash
    })
  )
}

function continuation(url: URL) {
  return `${authRedirectPath}?${new URLSearchParams({ next: destination(url) })}`
}

export function redirectAfterSession(url: URL, intent: "Continue" | "SignIn") {
  return intent === "Continue"
    ? destination(url)
    : `${signInPath}?${new URLSearchParams({ returnTo: continuation(url) })}`
}

function signInReturnTo(url: URL, fixtureEnabled: boolean) {
  if (!fixtureEnabled || url.pathname !== signInPath) return Option.none()

  return onlyParam(url, "returnTo").pipe(
    Option.flatMap((value) =>
      localPath(value, { origin: url.origin, path: authRedirectPath })
    )
  )
}

export function redirectAfterSignIn(
  url: URL,
  fixtureEnabled: boolean,
  acceptInvitationHref?: string
) {
  if (
    fixtureEnabled &&
    url.href === `${url.origin}${signInPath}?returnTo=%2Fadmin%2Fusers`
  ) {
    return "/admin/users"
  }
  const invitation =
    fixtureEnabled && acceptInvitationHref !== undefined
      ? readInvitationSignInReturn(url, acceptInvitationHref)
      : undefined
  return (
    invitation ??
    signInReturnTo(url, fixtureEnabled).pipe(
      Option.map(continuation),
      Option.getOrElse(() => accountPath)
    )
  )
}

export function twoFactorDestinationAfterSignIn(
  url: URL,
  fixtureEnabled: boolean
): TwoFactorDestination {
  return signInReturnTo(url, fixtureEnabled).pipe(
    Option.map(destination),
    Option.match({
      onNone: () => "account",
      onSome: (path) => (path === securityPath ? "security" : "account")
    })
  )
}
