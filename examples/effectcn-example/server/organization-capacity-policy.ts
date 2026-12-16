import { Array, Clock, Effect } from "effect"

export type OrganizationCapacityPolicy = {
  readonly membershipLimit?: number
  readonly invitationLimit?: number
}

export function resolveOrganizationCapacityPolicy({
  membershipLimit,
  invitationLimit
}: OrganizationCapacityPolicy): OrganizationCapacityPolicy | undefined {
  if (
    membershipLimit !== undefined &&
    (!Number.isSafeInteger(membershipLimit) || membershipLimit <= 0)
  ) {
    throw new Error(
      "Organization membership limit must be a positive safe integer."
    )
  }
  if (
    invitationLimit !== undefined &&
    (!Number.isSafeInteger(invitationLimit) || invitationLimit < 0)
  ) {
    throw new Error(
      "Organization invitation limit must be a nonnegative safe integer."
    )
  }

  if (membershipLimit === undefined && invitationLimit === undefined) {
    return undefined
  }
  return {
    ...(membershipLimit !== undefined && { membershipLimit }),
    ...(invitationLimit !== undefined && { invitationLimit })
  }
}

export function organizationCapacityHints(
  { membershipLimit, invitationLimit }: OrganizationCapacityPolicy,
  {
    memberCount,
    invitations
  }: {
    readonly memberCount: number
    readonly invitations: readonly {
      readonly status: string
      readonly expiresAt: Date
    }[]
  }
) {
  const now = Effect.runSync(Clock.currentTimeMillis)
  return {
    ...(membershipLimit !== undefined && {
      membershipFull: memberCount >= membershipLimit
    }),
    ...(invitationLimit !== undefined && {
      invitationLimitReached:
        Array.filter(
          invitations,
          ({ status, expiresAt }) =>
            status === "pending" && expiresAt.getTime() > now
        ).length >= invitationLimit
    })
  }
}
