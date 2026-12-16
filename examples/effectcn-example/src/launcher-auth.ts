import {
  getAuthLinkURL,
  getAuthRedirectAction,
  getAuthResultMessage,
  getSafeRedirectTo,
  localization,
  parseAuthResult
} from "@better-auth-ui/core"
import {
  authRedirectPath,
  redirectAfterSession,
  twoFactorDestinationPaths
} from "./auth-redirect"
import {
  invitationSignInHref,
  readInvitationTarget
} from "./invitation-auth-route"
import { publicSignInPath, publicSignUpPath } from "./public-navigation-meta"

function localDestination(url: URL, value: string | undefined) {
  const path = getSafeRedirectTo(value, url.origin)
  // Dot-segment normalization can leave a network-path reference.
  return path.startsWith("//") ? "/" : path
}

export function launcherDestination(url: URL) {
  const targets = [
    ...url.searchParams.getAll("redirectTo"),
    ...url.searchParams.getAll("returnTo")
  ]
  if (targets.length > 1) return "/"
  if (targets.length === 0) return twoFactorDestinationPaths.account

  return localDestination(url, targets[0])
}

export function launcherSessionRedirect(
  url: URL,
  intent: "Continue" | "SignIn"
) {
  if (
    url.searchParams.has("next") &&
    !url.searchParams.has("redirectTo") &&
    !url.searchParams.has("returnTo")
  ) {
    return redirectAfterSession(url, intent)
  }
  const current = new URL(url)
  current.searchParams.set("redirectTo", launcherDestination(url))

  return getAuthRedirectAction(current, intent === "Continue", publicSignInPath)
    .to
}

export function launcherChallengeSource(
  url: URL,
  acceptInvitationHref?: string
) {
  const target = launcherDestination(url)
  const destination = new URL(target, url.origin)
  const path =
    destination.pathname === authRedirectPath
      ? launcherSessionRedirect(destination, "Continue")
      : target
  if (
    acceptInvitationHref &&
    readInvitationTarget(path, acceptInvitationHref)
  ) {
    return new URL(invitationSignInHref(path), url.origin)
  }

  // The existing challenge adapter persists only named destinations and validated invitations.
  const source = new URL(publicSignInPath, url.origin)
  if (path === twoFactorDestinationPaths.security) {
    source.searchParams.set(
      "returnTo",
      `${authRedirectPath}?${new URLSearchParams({ next: path })}`
    )
  }
  return source
}

export function launcherLink(url: URL, href: string) {
  return url.searchParams.has("redirectTo") || url.searchParams.has("returnTo")
    ? getAuthLinkURL(href, launcherDestination(url))
    : href
}

export function launcherResult(url: URL) {
  const result = parseAuthResult(
    url.search,
    url.pathname === "/auth/error" ? "danger" : "success"
  )
  const { auth } = localization
  const actions = {
    accountSettings: {
      label: auth.callbackViewAccountSettings,
      href: twoFactorDestinationPaths.security
    },
    continue: { label: auth.callbackContinue, href: launcherDestination(url) },
    forgotPassword: {
      label: auth.forgotPassword,
      href: "/auth/forgot-password"
    },
    signIn: { label: auth.signIn, href: publicSignInPath },
    signUp: { label: auth.signUp, href: publicSignUpPath },
    verifyEmail: { label: auth.verifyEmail, href: "/auth/verify-email" }
  }

  return {
    ...getAuthResultMessage(result, localization),
    ...actions[result.action],
    intent: result.intent
  }
}
