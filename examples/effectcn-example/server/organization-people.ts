import { APIError } from "better-auth/api"
import { Array } from "effect"
import type { prepareResendAvailability } from "./organization-resend-invitation.ts"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationCapacityHints,
  type OrganizationCapacityPolicy
} from "./organization-capacity-policy.ts"
import {
  assignableStaticInvitationRoles,
  isStaticInvitationRole,
  isStaticInvitationRoleList,
  type StaticInvitationRole
} from "./organization-invitation-roles.ts"
import {
  readOrganizationMemberPage,
  type MemberPageInput
} from "./organization-member-page.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const peopleApiPath = `${organizationSettingsApiPath}/people`
const memberPageSize = 25

export const isOrganizationPeopleApiPath = (path: string) =>
  path === peopleApiPath || path.startsWith(`${peopleApiPath}/`)

type ProviderMember = {
  readonly organizationId?: string
  readonly userId?: string
  readonly id: string
  readonly role: string
  readonly user: { readonly name: string; readonly email: string }
}

type ProviderInvitation = {
  readonly organizationId: string
  readonly id: string
  readonly email: string
  readonly role: string
  readonly status: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

type InvitationRole = StaticInvitationRole | StaticInvitationRole[]

type PeopleMethods = {
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: { readonly invitation: ["create"] }
    }
  }) => Promise<{ readonly success: unknown }>
  readonly getActiveMemberRole: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<{ readonly role: string }>
  readonly listMembers: (input: {
    readonly headers: Headers
    readonly query: {
      readonly organizationId: string
      readonly limit: number
      readonly offset: number
      readonly sortBy: "id" | "role"
      readonly sortDirection: "asc" | "desc"
      readonly filterField?: "role" | "userId"
      readonly filterOperator?: "eq" | "contains"
      readonly filterValue?: string
    }
  }) => Promise<{
    readonly members: readonly ProviderMember[]
    readonly total: number
  }>
  readonly listInvitations: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<readonly ProviderInvitation[]>
  readonly createInvitation: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly email: string
      readonly role: InvitationRole
    }
  }) => Promise<ProviderInvitation>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function hasOrganizationPeopleMethods(
  api: object
): api is PeopleMethods {
  return (
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "getActiveMemberRole" in api &&
    typeof api.getActiveMemberRole === "function" &&
    "listMembers" in api &&
    typeof api.listMembers === "function" &&
    "listInvitations" in api &&
    typeof api.listInvitations === "function" &&
    "createInvitation" in api &&
    typeof api.createInvitation === "function"
  )
}

async function readInvitationInput(
  request: Request,
  allowMultipleRoles: boolean
) {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json") {
    return undefined
  }

  const body = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in body)) {
    return undefined
  }

  try {
    const input: unknown = JSON.parse(body.text)
    if (
      !input ||
      typeof input !== "object" ||
      !("email" in input) ||
      typeof input.email !== "string"
    ) {
      return undefined
    }

    const email = input.email.trim().toLowerCase()
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(email)) {
      return undefined
    }

    const fieldCount = Object.keys(input).length
    if (
      fieldCount === 2 &&
      "selectedRole" in input &&
      isStaticInvitationRole(input.selectedRole)
    ) {
      return { email, selectedRole: input.selectedRole }
    }
    if (
      allowMultipleRoles &&
      fieldCount === 2 &&
      "selectedRoles" in input &&
      isStaticInvitationRoleList(input.selectedRoles)
    ) {
      return { email, selectedRole: input.selectedRoles }
    }
    if (fieldCount === 1) {
      return { email }
    }
    return undefined
  } catch {
    return undefined
  }
}

type RosterScope = {
  readonly headers: Headers
  readonly organizationId: string
}

function projectMember({ id, role, user: { name, email } }: ProviderMember) {
  return { id, name, email, role }
}

type ViewerScope = RosterScope & { readonly userId: string }

const hasOwnerRole = (member: ProviderMember) =>
  Array.contains(member.role.split(","), "owner")

function confirmedViewer(rows: readonly ProviderMember[], scope: ViewerScope) {
  const matches = Array.filter(rows, (row) => row.userId === scope.userId)
  const [viewer] = matches
  return matches.length === 1 &&
    viewer?.organizationId === scope.organizationId &&
    viewer.id &&
    viewer.role.trim()
    ? viewer
    : undefined
}

function viewerHint(
  viewer: ProviderMember,
  candidates: readonly ProviderMember[],
  scope: ViewerScope
) {
  if (!hasOwnerRole(viewer)) return { id: viewer.id, canLeave: true }
  if (
    !Array.every(
      candidates,
      (row) =>
        row.organizationId === scope.organizationId &&
        !!row.userId &&
        !!row.id &&
        !!row.role.trim()
    )
  )
    return undefined
  const canLeave = candidates.some(
    (row) =>
      row.userId !== scope.userId && row.id !== viewer.id && hasOwnerRole(row)
  )
  if (
    !canLeave &&
    !candidates.some(
      (row) =>
        row.id === viewer.id &&
        row.userId === viewer.userId &&
        hasOwnerRole(row)
    )
  )
    return undefined
  return { id: viewer.id, canLeave }
}

async function pagedViewerMembership(
  provider: PeopleMethods,
  scope: ViewerScope
) {
  const { headers, organizationId, userId } = scope
  const query = {
    organizationId,
    offset: 0,
    sortBy: "id",
    sortDirection: "asc"
  } as const
  try {
    const match = await provider.listMembers({
      headers,
      query: {
        ...query,
        limit: 1,
        filterField: "userId",
        filterOperator: "eq",
        filterValue: userId
      }
    })
    const viewer = confirmedViewer(match.members, scope)
    if (!viewer || match.total !== 1 || match.members.length !== 1)
      return undefined
    if (!hasOwnerRole(viewer)) return viewerHint(viewer, [], scope)
    // Substring filtering includes mixed roles; only exact role tokens grant the hint.
    const owners = await provider.listMembers({
      headers,
      query: {
        ...query,
        limit: 100,
        filterField: "role",
        filterOperator: "contains",
        filterValue: "owner"
      }
    })
    const hint = viewerHint(viewer, owners.members, scope)
    return hint?.canLeave || owners.total === owners.members.length
      ? hint
      : undefined
  } catch {
    // Older providers may not support the supplementary lookup.
    return undefined
  }
}

async function listRoster(provider: PeopleMethods, scope: ViewerScope) {
  const { headers, organizationId } = scope
  const roster: ProviderMember[] = []
  for (;;) {
    const { members, total } = await provider.listMembers({
      headers,
      query: {
        organizationId,
        limit: memberPageSize,
        offset: roster.length,
        sortBy: "id",
        sortDirection: "asc"
      }
    })
    roster.push(...members)
    if (roster.length >= total) {
      const viewer = confirmedViewer(roster, scope)
      return {
        viewerMembership: viewer && viewerHint(viewer, roster, scope),
        members: Array.map(roster, projectMember),
        memberCount: total
      }
    }
    if (Array.isReadonlyArrayEmpty(members)) {
      throw new Error("Organization provider returned an incomplete roster.")
    }
  }
}

async function listMemberPage(
  provider: PeopleMethods,
  {
    headers,
    organizationId,
    page: { limit, offset, role, sortDirection },
    includeMembershipCapacity
  }: RosterScope & {
    readonly page: MemberPageInput
    readonly includeMembershipCapacity: boolean
  }
) {
  const { members, total } = await provider.listMembers({
    headers,
    query: {
      organizationId,
      limit,
      offset,
      // Explicit sorting follows the role column; tied roles have no ordering guarantee.
      sortBy: sortDirection === undefined ? "id" : "role",
      sortDirection: sortDirection ?? "asc",
      ...(role !== undefined && {
        filterField: "role",
        filterOperator: "eq",
        filterValue: role
      })
    }
  })
  // Capacity uses the unfiltered total, not the selected role's count.
  const memberCount =
    role !== undefined && includeMembershipCapacity
      ? (
          await provider.listMembers({
            headers,
            query: {
              organizationId,
              limit: 1,
              offset: 0,
              sortBy: "id",
              sortDirection: "asc"
            }
          })
        ).total
      : total
  return {
    members: Array.map(members, projectMember),
    memberCount,
    memberPage: { limit, offset, total }
  }
}

function invitationProjection({
  id,
  email,
  role,
  status,
  createdAt
}: ProviderInvitation) {
  return { id, email, role, status, createdAt: createdAt.toISOString() }
}

async function readAssignableInvitationRoles(
  provider: PeopleMethods,
  {
    headers,
    organizationId,
    allowMultipleRoles
  }: RosterScope & { readonly allowMultipleRoles: boolean }
) {
  // Explicit scope overrides the active organization; omitted userId means the session user.
  const { role } = await provider.getActiveMemberRole({
    headers,
    query: { organizationId }
  })
  return assignableStaticInvitationRoles(role, allowMultipleRoles)
}

async function inviteMember(
  provider: PeopleMethods,
  {
    headers,
    organizationId,
    email,
    role
  }: {
    readonly headers: Headers
    readonly organizationId: string
    readonly email: string
    readonly role: InvitationRole
  }
) {
  const expectedRole = typeof role === "string" ? role : Array.join(role, ",")
  const invited = await provider.createInvitation({
    headers,
    body: { organizationId, email, role }
  })
  if (
    invited.organizationId !== organizationId ||
    invited.role !== expectedRole
  ) {
    return organizationResponse(503, "UNAVAILABLE")
  }
  return Response.json(
    { organizationId, invitation: invitationProjection(invited) },
    { headers: privateOrganizationHeaders }
  )
}

function providerFailure(
  cause: unknown,
  capacityPolicy: OrganizationCapacityPolicy | undefined
) {
  if (cause instanceof APIError) {
    switch (cause.body?.code ?? "") {
      case "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION":
      case "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION":
      case "ORGANIZATION_NOT_FOUND":
      case "MEMBER_NOT_FOUND": {
        return organizationResponse(404, "NOT_FOUND")
      }
      case "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION":
      case "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION": {
        return organizationResponse(409, "INVITATION_CONFLICT")
      }
      case "INVITATION_LIMIT_REACHED": {
        if (capacityPolicy?.invitationLimit !== undefined) {
          return organizationResponse(409, "INVITATION_LIMIT_REACHED")
        }
        break
      }
      case "INVALID_EMAIL": {
        return organizationResponse(400, "INVALID_INPUT")
      }
      default: {
        break
      }
    }
    if (cause.status === "FORBIDDEN") {
      return organizationResponse(403, "FORBIDDEN")
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationPeople({
  provider,
  readSession,
  capacityPolicy,
  resendAvailability,
  exposeOrganizationInvitationRoles,
  organizationAllowMultipleRoles
}: {
  readonly provider: PeopleMethods
  readonly readSession: ReadSession
  readonly resendAvailability?:
    | ReturnType<typeof prepareResendAvailability>
    | undefined
  readonly capacityPolicy?: OrganizationCapacityPolicy | undefined
  readonly exposeOrganizationInvitationRoles?: true | undefined
  readonly organizationAllowMultipleRoles?: true | undefined
}) {
  const allowMultipleRoles = organizationAllowMultipleRoles === true
  const discoverInvitationRoles =
    exposeOrganizationInvitationRoles === true || allowMultipleRoles
  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const { method } = request
    const { pathname: path, search } = new URL(request.url)
    const organizationId = path.slice(peopleApiPath.length + 1)
    if (
      !checks.exact ||
      !path.startsWith(`${peopleApiPath}/`) ||
      !/^[\w-]{1,128}$/u.test(organizationId) ||
      (method !== "GET" && method !== "POST")
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) {
      return organizationResponse(403, "FORBIDDEN")
    }
    const headers = checks.sessionHeaders
    if (!headers.has("Cookie")) {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
    const page =
      method === "GET" && search
        ? readOrganizationMemberPage(search)
        : undefined
    if (method === "GET" && search && page === undefined) {
      return organizationResponse(400, "INVALID_INPUT")
    }

    try {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }

      // The provider rejects nonmembers before checking this organization's permission.
      const { success } = await provider.hasPermission({
        headers,
        body: { organizationId, permissions: { invitation: ["create"] } }
      })
      const canInvite = success === true
      if (method === "POST") {
        if (!canInvite) {
          return organizationResponse(403, "FORBIDDEN")
        }
        const input = await readInvitationInput(request, allowMultipleRoles)
        if (input === undefined) {
          return organizationResponse(400, "INVALID_INPUT")
        }
        const { email, selectedRole } = input

        if (selectedRole !== undefined) {
          const allowedRoles = await readAssignableInvitationRoles(provider, {
            headers,
            organizationId,
            allowMultipleRoles
          })
          const requestedRoles =
            typeof selectedRole === "string" ? [selectedRole] : selectedRole
          if (
            !Array.every(requestedRoles, (role) =>
              Array.contains(allowedRoles, role)
            )
          ) {
            return organizationResponse(403, "FORBIDDEN")
          }
        }
        return await inviteMember(provider, {
          headers,
          organizationId,
          email,
          role: selectedRole ?? "member"
        })
      }

      const scope = { headers, organizationId, userId: live.user.id }
      const [roster, invitations, assignableRoles] = await Promise.all([
        page === undefined
          ? listRoster(provider, scope)
          : listMemberPage(provider, {
              headers,
              organizationId,
              page,
              includeMembershipCapacity:
                canInvite && capacityPolicy?.membershipLimit !== undefined
            }),
        canInvite
          ? provider.listInvitations({ headers, query: { organizationId } })
          : [],
        canInvite
          ? readAssignableInvitationRoles(provider, {
              headers,
              organizationId,
              allowMultipleRoles
            })
          : []
      ])
      const resendable =
        canInvite && resendAvailability
          ? resendAvailability(organizationId, live.user.id, allowMultipleRoles)
          : undefined
      const viewerMembership =
        "viewerMembership" in roster
          ? roster.viewerMembership
          : await pagedViewerMembership(provider, scope)
      return Response.json(
        {
          organizationId,
          ...(viewerMembership && { viewerMembership }),
          members: roster.members,
          ...("memberPage" in roster && { memberPage: roster.memberPage }),
          invitations: Array.map(
            invitations.filter(
              (row) =>
                row.organizationId === organizationId &&
                (!row.role.split(",").includes("owner") ||
                  assignableRoles.some((role) => role === "owner"))
            ),
            (row) => ({
              ...invitationProjection(row),
              ...(resendAvailability && {
                canResend:
                  row.organizationId === organizationId &&
                  (resendable?.has(row.id) ?? false)
              })
            })
          ),
          canInvite,
          ...(discoverInvitationRoles && { assignableRoles }),
          ...(allowMultipleRoles && { allowMultipleRoles }),
          ...(canInvite &&
            capacityPolicy && {
              capacity: organizationCapacityHints(capacityPolicy, {
                memberCount: roster.memberCount,
                invitations
              })
            })
        },
        { headers: privateOrganizationHeaders }
      )
    } catch (cause) {
      return providerFailure(cause, capacityPolicy)
    }
  }
}
