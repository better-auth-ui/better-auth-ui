import { baseAuthViewPaths } from "./organization-route-config.ts"

const signInPath = `/auth/${baseAuthViewPaths.signIn}`

export function readInvitationTarget(target: string, href: string) {
  const prefix = `${href}?invitationId=`
  if (!target.startsWith(prefix)) {
    return undefined
  }

  const id = target.slice(prefix.length)
  return id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)
    ? id
    : undefined
}

export function readInvitationAuthRoute(url: URL, href: string) {
  return readInvitationTarget(url.href.slice(url.origin.length), href)
}

export function invitationSignInHref(target: string) {
  return `${signInPath}?${new URLSearchParams({ returnTo: target })}`
}

export function readInvitationSignInReturn(url: URL, href: string) {
  const target = url.searchParams.get("returnTo")
  if (
    target === null ||
    url.href !== `${url.origin}${invitationSignInHref(target)}` ||
    readInvitationTarget(target, href) === undefined
  ) {
    return undefined
  }

  return target
}
