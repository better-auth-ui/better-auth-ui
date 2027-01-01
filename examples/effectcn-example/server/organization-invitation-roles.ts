import { Array } from "effect"

const ownerInvitationRoles = ["owner", "admin", "member"] as const
const adminInvitationRoles = ["admin", "member"] as const

export type StaticInvitationRole = (typeof ownerInvitationRoles)[number]

export function isStaticInvitationRole(
  input: unknown
): input is StaticInvitationRole {
  return Array.some(ownerInvitationRoles, (role) => role === input)
}

export function isStaticInvitationRoleList(
  input: unknown
): input is StaticInvitationRole[] {
  return (
    Array.isArray(input) &&
    Array.isArrayNonEmpty(input) &&
    input.length <= ownerInvitationRoles.length &&
    Array.every(input, isStaticInvitationRole) &&
    Array.dedupe(input).length === input.length
  )
}

export function assignableStaticInvitationRoles(
  providerRole: string,
  allowMultipleRoles: boolean
): readonly StaticInvitationRole[] {
  const roles = allowMultipleRoles ? providerRole.split(",") : [providerRole]
  // Do not extract privileges from malformed or custom provider roles.
  if (!isStaticInvitationRoleList(roles)) {
    return []
  }
  if (Array.contains(roles, "owner")) {
    return ownerInvitationRoles
  }
  if (Array.contains(roles, "admin")) {
    return adminInvitationRoles
  }
  return []
}
