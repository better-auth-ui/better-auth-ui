import { APIError } from "better-auth/api"
import type { DatabaseSync } from "node:sqlite"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationTeamRenameScope } from "./organization-team-rename.ts"

const candidatesPath = `${organizationSettingsApiPath}/team-member-candidates`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamMemberCandidatesPath = (path: string) =>
  path === candidatesPath || path.startsWith(`${candidatesPath}/`)

type TeamScope = { readonly organizationId: string; readonly teamId: string }
type Page = { readonly after: string; readonly limit: number }
type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>
type HasPermission = (input: {
  readonly headers: Headers
  readonly body: {
    readonly organizationId: string
    readonly permissions: { readonly member: ["update"] }
  }
}) => Promise<{ readonly success: unknown }>
type Serialize = <T>(
  organizationId: string,
  read: () => Promise<T>
) => Promise<T>

function parsePage(query: URLSearchParams): Page | undefined {
  if (
    [...query.keys()].some((key) => key !== "after" && key !== "limit") ||
    query.getAll("after").length > 1 ||
    query.getAll("limit").length > 1
  )
    return undefined
  const rawLimit = query.get("limit")
  if (rawLimit !== null && !/^[1-9][0-9]?$/u.test(rawLimit)) return undefined
  const limit = rawLimit === null ? 20 : Number(rawLimit)
  const after = query.get("after")
  if (limit > 25 || (after !== null && !validId(after))) return undefined
  return { limit, after: after ?? "" }
}

export function prepareOrganizationTeamMemberCandidates(
  database: DatabaseSync,
  maximumMembersPerTeam?: number
) {
  const read = database.prepare(`
    SELECT DISTINCT candidate.userId,
      COALESCE(NULLIF(account.name, ''), NULLIF(account.email, ''), candidate.userId) AS label
    FROM member AS candidate
    JOIN team AS target ON target.organizationId = candidate.organizationId
    JOIN user AS account ON account.id = candidate.userId
    WHERE target.organizationId = ? AND target.id = ?
      AND candidate.userId COLLATE BINARY > ?
      AND NOT EXISTS (
        SELECT 1 FROM teamMember AS assignment
        WHERE assignment.teamId = target.id AND assignment.userId = candidate.userId
      )
    ORDER BY candidate.userId COLLATE BINARY
    LIMIT ?
  `)
  const readFullness = database.prepare(`
    SELECT (
      SELECT COUNT(*) FROM teamMember AS assignment
      WHERE assignment.teamId = target.id
    ) >= ? AS full
    FROM team AS target
    WHERE target.organizationId = ? AND target.id = ?
  `)
  return ({ organizationId, teamId }: TeamScope, { limit, after }: Page) => {
    const rows = read.all(organizationId, teamId, after, limit + 1)
    const candidates = rows.slice(0, limit).map(({ userId, label }) => {
      if (
        typeof userId !== "string" ||
        !validId(userId) ||
        typeof label !== "string" ||
        label.length === 0
      ) {
        throw new TypeError("Invalid team candidate.")
      }
      return { userId, label }
    })
    const nextCursor =
      rows.length > limit ? (candidates.at(-1)?.userId ?? null) : null
    if (maximumMembersPerTeam === undefined) return { candidates, nextCursor }
    // Only project the scoped boolean; roster data and occupancy stay private.
    const full = readFullness.get(
      maximumMembersPerTeam,
      organizationId,
      teamId
    )?.["full"]
    if (full !== 0 && full !== 1)
      throw new TypeError("Invalid team fullness result.")
    return { candidates, nextCursor, teamMemberLimitReached: full === 1 }
  }
}

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    if (cause.body?.code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION")
      return organizationResponse(404, "NOT_FOUND")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
    if (cause.status === "FORBIDDEN")
      return organizationResponse(403, "FORBIDDEN")
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationTeamMemberCandidates({
  readSession,
  hasScopedTeam,
  hasPermission,
  readCandidates,
  serialize
}: {
  readonly readSession: ReadSession
  readonly hasScopedTeam: ReturnType<typeof prepareOrganizationTeamRenameScope>
  readonly hasPermission: HasPermission
  readonly readCandidates: ReturnType<
    typeof prepareOrganizationTeamMemberCandidates
  >
  readonly serialize: Serialize
}) {
  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const { pathname, searchParams } = new URL(request.url)
    const [organizationId, teamId, extra] = pathname
      .slice(candidatesPath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${candidatesPath}/`) ||
      extra !== undefined ||
      !organizationId ||
      !validId(organizationId) ||
      !teamId ||
      !validId(teamId)
    )
      return organizationResponse(404, "NOT_FOUND")
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    const page = parsePage(searchParams)
    if (!page) return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    const scope = { organizationId, teamId }
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.session.userId !== actor.user.id)
          return organizationResponse(401, "UNAUTHENTICATED")
        if (!hasScopedTeam(scope, actor.user.id))
          return organizationResponse(404, "NOT_FOUND")
        // Match addTeamMember's current provider grant, independent of roster access.
        const { success } = await hasPermission({
          headers,
          body: { organizationId, permissions: { member: ["update"] } }
        })
        if (success === false) return organizationResponse(403, "FORBIDDEN")
        if (success !== true) return organizationResponse(503, "UNAVAILABLE")
        if (!hasScopedTeam(scope, actor.user.id))
          return organizationResponse(404, "NOT_FOUND")
        return Response.json(
          { ...scope, ...readCandidates(scope, page) },
          { headers: privateOrganizationHeaders }
        )
      })
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
