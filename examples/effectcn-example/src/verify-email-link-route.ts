import { Option } from "effect"

export const verifyEmailLinkPath = "/auth/verify-email-link"
export const verifyEmailLinkStatusMeta = "fixture-email-link-status"

export type VerifyEmailLinkStatus = "unverified" | "verified" | "unavailable"

export function readMaybeVerifyEmailLinkStatus(
  head: HTMLHeadElement
): Option.Option<VerifyEmailLinkStatus> {
  const markers = head.querySelectorAll<HTMLMetaElement>(
    `meta[name="${verifyEmailLinkStatusMeta}"]`
  )
  if (markers.length !== 1) {
    return Option.none()
  }

  return Option.fromUndefinedOr(markers[0]?.content).pipe(
    Option.filter(
      (status): status is VerifyEmailLinkStatus =>
        status === "unverified" ||
        status === "verified" ||
        status === "unavailable"
    )
  )
}

export function readVerifyEmailLinkStatus(head: HTMLHeadElement) {
  return Option.getOrUndefined(readMaybeVerifyEmailLinkStatus(head))
}
