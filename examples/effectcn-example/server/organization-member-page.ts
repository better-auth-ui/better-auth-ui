import {
  isStaticInvitationRole,
  type StaticInvitationRole
} from "./organization-invitation-roles.ts"

export type MemberPageInput = {
  readonly limit: number
  readonly offset: number
  readonly role: StaticInvitationRole | undefined
  readonly sortDirection: "asc" | "desc" | undefined
}

function readCanonicalInteger(text: string | undefined) {
  if (text === undefined || !/^(?:0|[1-9][0-9]{0,15})$/u.test(text)) {
    return undefined
  }
  const value = Number(text)
  return Number.isSafeInteger(value) ? value : undefined
}

export function readOrganizationMemberPage(
  search: string
): MemberPageInput | undefined {
  // All accepted names and values are literal ASCII; bound work before splitting.
  if (!search.startsWith("?") || search.length > 80) {
    return undefined
  }
  const fields = new Map<string, string>()
  for (const field of search.slice(1).split("&")) {
    const match = /^(limit|offset|role|sortDirection)=([A-Za-z0-9]+)$/u.exec(
      field
    )
    const [, key, value] = match ?? []
    if (key === undefined || value === undefined || fields.has(key)) {
      return undefined
    }
    fields.set(key, value)
  }

  const limit = readCanonicalInteger(fields.get("limit"))
  const offset = readCanonicalInteger(fields.get("offset"))
  const role = fields.get("role")
  const sortDirection = fields.get("sortDirection")
  if (
    limit === undefined ||
    limit < 1 ||
    limit > 100 ||
    offset === undefined ||
    (role !== undefined && !isStaticInvitationRole(role)) ||
    (sortDirection !== undefined &&
      sortDirection !== "asc" &&
      sortDirection !== "desc")
  ) {
    return undefined
  }
  return { limit, offset, role, sortDirection }
}
