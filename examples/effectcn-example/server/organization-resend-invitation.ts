import type { DatabaseSync } from "node:sqlite"
import { APIError } from "better-auth/api"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import type { createInvitationDecisionQueue } from "./organization-cancel-invitation.ts"
import {
  assignableStaticInvitationRoles,
  isStaticInvitationRoleList,
  type StaticInvitationRole
} from "./organization-invitation-roles.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const prefix = `${organizationSettingsApiPath}/people/`
const suffix = "/resend-invitation"
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)
export const isOrganizationResendInvitationPath = (path: string) =>
  path.startsWith(prefix) && path.endsWith(suffix)

export function canResendOrganizationInvitation({
  canInvite,
  allowMultipleRoles,
  assignableRoles,
  invitation,
  now
}: {
  readonly canInvite: boolean
  readonly allowMultipleRoles: boolean
  readonly assignableRoles: readonly StaticInvitationRole[]
  readonly invitation: {
    readonly role: string
    readonly expiresAt: Date
    readonly status: string
  }
  readonly now: number
}) {
  const roles = invitation.role.split(",")
  return (
    canInvite &&
    invitation.status === "pending" &&
    invitation.expiresAt.getTime() > now &&
    (allowMultipleRoles || roles.length === 1) &&
    isStaticInvitationRoleList(roles) &&
    roles.every((role) => assignableRoles.includes(role))
  )
}

type Target = { readonly organizationId: string; readonly invitationId: string }
export type ConfirmInvitationDelivery = (target: Target) => Promise<boolean>

const recipientIsNotMember = `NOT EXISTS (SELECT 1 FROM member m JOIN user u ON u.id = m.userId
      WHERE m.organizationId = invitation.organizationId AND u.email = invitation.email COLLATE NOCASE)`

export function prepareResendAvailability(database: DatabaseSync) {
  const candidates =
    database.prepare(`SELECT invitation.id, invitation.role, invitation.status, invitation.expiresAt, actor.role AS actorRole
    FROM invitation JOIN member actor ON actor.organizationId = invitation.organizationId AND actor.userId = ?
    WHERE invitation.organizationId = ? AND invitation.status = 'pending' AND ${recipientIsNotMember}`)
  return (
    organizationId: string,
    userId: string,
    allowMultipleRoles: boolean
  ) => {
    const now = Date.now()
    const ids = new Set<string>()
    for (const row of candidates.all(userId, organizationId)) {
      const { id, role, status, expiresAt, actorRole } = row
      if (
        typeof id === "string" &&
        typeof role === "string" &&
        typeof status === "string" &&
        typeof expiresAt === "string" &&
        typeof actorRole === "string" &&
        canResendOrganizationInvitation({
          canInvite: true,
          allowMultipleRoles,
          assignableRoles: assignableStaticInvitationRoles(
            actorRole,
            allowMultipleRoles
          ),
          invitation: { role, status, expiresAt: new Date(expiresAt) },
          now
        })
      )
        ids.add(id)
    }
    return ids
  }
}

export function prepareInvitationRenewal(database: DatabaseSync) {
  const lookup =
    database.prepare(`SELECT i.role, i.status, i.expiresAt, m.role AS actorRole FROM invitation i
    LEFT JOIN member m ON m.organizationId = i.organizationId AND m.userId = ?
    WHERE i.organizationId = ? AND i.id = ?`)
  const update = database.prepare(`UPDATE invitation SET expiresAt = ?
    WHERE organizationId = ? AND id = ? AND role = ? AND status = 'pending' AND julianday(expiresAt) > julianday(?)
    AND ${recipientIsNotMember}`)
  return (target: Target, userId: string, allowMultipleRoles: boolean) => {
    const { organizationId, invitationId } = target
    const row = lookup.get(userId, organizationId, invitationId)
    if (!row) return organizationResponse(404, "NOT_FOUND")
    const now = Date.now()
    if (
      row["status"] !== "pending" ||
      typeof row["expiresAt"] !== "string" ||
      !(Date.parse(row["expiresAt"]) > now)
    )
      return organizationResponse(409, "INVITATION_UNAVAILABLE")
    if (
      typeof row["actorRole"] !== "string" ||
      typeof row["role"] !== "string" ||
      !canResendOrganizationInvitation({
        canInvite: true,
        allowMultipleRoles,
        assignableRoles: assignableStaticInvitationRoles(
          row["actorRole"],
          allowMultipleRoles
        ),
        invitation: {
          role: row["role"],
          status: row["status"],
          expiresAt: new Date(row["expiresAt"])
        },
        now
      })
    )
      return organizationResponse(403, "FORBIDDEN")
    // Match Better Auth's default 48-hour renewal. Never select by email or insert.
    const result = update.run(
      new Date(now + 48 * 3_600_000).toISOString(),
      organizationId,
      invitationId,
      row["role"],
      new Date(now).toISOString()
    )
    return result.changes === 1
      ? undefined
      : organizationResponse(409, "INVITATION_UNAVAILABLE")
  }
}

async function readId(request: Request) {
  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  )
    return undefined
  const body = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in body)) return undefined
  try {
    const value: unknown = JSON.parse(body.text)
    return typeof value === "object" &&
      value !== null &&
      Object.keys(value).length === 1 &&
      "invitationId" in value &&
      typeof value.invitationId === "string" &&
      validId(value.invitationId)
      ? value.invitationId
      : undefined
  } catch {
    return undefined
  }
}

export function createFixtureOrganizationResendInvitation(options: {
  readonly renew: ReturnType<typeof prepareInvitationRenewal>
  readonly decideInvitation: ReturnType<typeof createInvitationDecisionQueue>
  readonly allowMultipleRoles: boolean
  readonly confirmDelivery?: ConfirmInvitationDelivery | undefined
  readonly readSession: (headers: Headers) => Promise<{
    readonly user: { readonly id: string }
    readonly session: { readonly userId: string }
  } | null>
  readonly provider: {
    readonly hasPermission: (input: {
      headers: Headers
      body: { organizationId: string; permissions: { invitation: ["create"] } }
    }) => Promise<{ readonly success: unknown }>
  }
}) {
  return async (
    request: Request,
    {
      exact,
      sameSite,
      sessionHeaders: headers
    }: { exact: boolean; sameSite: boolean; sessionHeaders: Headers }
  ) => {
    const path = new URL(request.url).pathname
    const organizationId = path.slice(prefix.length, -suffix.length)
    if (
      !exact ||
      !isOrganizationResendInvitationPath(path) ||
      !validId(organizationId) ||
      request.method !== "POST"
    )
      return organizationResponse(404, "NOT_FOUND")
    if (!sameSite) return organizationResponse(403, "FORBIDDEN")
    if (!headers.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")
    const invitationId = await readId(request)
    if (!invitationId) return organizationResponse(400, "INVALID_INPUT")
    try {
      return await options.decideInvitation(invitationId, async () => {
        const live = await options.readSession(headers)
        if (!live || live.user.id !== live.session.userId)
          return organizationResponse(401, "UNAUTHENTICATED")
        const permission = await options.provider.hasPermission({
          headers,
          body: { organizationId, permissions: { invitation: ["create"] } }
        })
        if (permission.success !== true)
          return organizationResponse(403, "FORBIDDEN")
        const target = { organizationId, invitationId }
        const denied = options.renew(
          target,
          live.user.id,
          options.allowMultipleRoles
        )
        if (denied) return denied
        // The fixture sends no mail. Callback failure does not undo a committed renewal.
        let confirmed = false
        try {
          confirmed = (await options.confirmDelivery?.(target)) === true
        } catch {
          /* Delivery remains unconfirmed; do not retry. */
        }
        return Response.json(
          {
            action: "resend",
            ...target,
            delivery: confirmed ? "confirmed" : "not-confirmed"
          },
          { headers: privateOrganizationHeaders }
        )
      })
    } catch (cause) {
      if (cause instanceof APIError) {
        if (cause.status === "UNAUTHORIZED")
          return organizationResponse(401, "UNAUTHENTICATED")
        if (cause.status === "FORBIDDEN")
          return organizationResponse(403, "FORBIDDEN")
        if (
          [
            "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION",
            "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION",
            "ORGANIZATION_NOT_FOUND",
            "MEMBER_NOT_FOUND"
          ].includes(cause.body?.code ?? "")
        )
          return organizationResponse(404, "NOT_FOUND")
      }
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
