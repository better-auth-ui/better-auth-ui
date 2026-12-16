import { APIError } from "better-auth/api"

export type OrganizationCreationPolicy = {
  readonly allow?: boolean
  readonly organizationLimit?: number
}

type CreationDenialCode =
  | "ORGANIZATION_CREATION_DISABLED"
  | "ORGANIZATION_LIMIT_REACHED"

type CreationEligibility =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly code: CreationDenialCode }

export function resolveOrganizationCreationPolicy({
  allow = true,
  organizationLimit
}: OrganizationCreationPolicy) {
  if (typeof allow !== "boolean") {
    throw new TypeError("Organization creation allow must be a boolean.")
  }
  if (
    organizationLimit !== undefined &&
    (!Number.isSafeInteger(organizationLimit) || organizationLimit < 0)
  ) {
    throw new Error(
      "Organization creation limit must be a nonnegative safe integer."
    )
  }
  return {
    allowUserToCreateOrganization: allow,
    ...(organizationLimit !== undefined && { organizationLimit })
  }
}

export function creationEligibility(
  policy: ReturnType<typeof resolveOrganizationCreationPolicy>,
  membershipCount: number
): CreationEligibility {
  if (!policy.allowUserToCreateOrganization) {
    return { allowed: false, code: "ORGANIZATION_CREATION_DISABLED" }
  }
  if (
    policy.organizationLimit !== undefined &&
    membershipCount >= policy.organizationLimit
  ) {
    return { allowed: false, code: "ORGANIZATION_LIMIT_REACHED" }
  }
  return { allowed: true }
}

export function providerCreationDenial(
  cause: unknown
): CreationDenialCode | undefined {
  if (!(cause instanceof APIError) || cause.status !== "FORBIDDEN") {
    return undefined
  }
  const code = cause.body?.code
  if (code === "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION")
    return "ORGANIZATION_CREATION_DISABLED"
  if (code === "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS")
    return "ORGANIZATION_LIMIT_REACHED"
  return undefined
}
