import { APIError } from "better-auth/api"
import { Option, Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationTeamRenameScope } from "./organization-team-rename.ts"
import type { prepareOrganizationUserTeams } from "./organization-user-teams.ts"

const removalPath = `${organizationSettingsApiPath}/team-member-remove`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamMemberRemovePath = (path: string) =>
  path === removalPath || path.startsWith(`${removalPath}/`)

type TeamScope = {
  readonly organizationId: string
  readonly teamId: string
}
type Assignment = TeamScope & { readonly userId: string }
type Target = { readonly userId: string } | { readonly teamMemberId: string }
type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>
type HasPermission = (input: {
  readonly headers: Headers
  readonly body: {
    readonly organizationId: string
    readonly permissions: { readonly member: ["delete"] }
  }
}) => Promise<{ readonly success: unknown }>
type RemoveTeamMember = (input: {
  readonly headers: Headers
  readonly body: Assignment
}) => Promise<unknown>
type Serialize = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

const decodeReceipt = Schema.decodeUnknownOption(
  Schema.Struct({
    message: Schema.Literal("Team member removed successfully.")
  }),
  { onExcessProperty: "error" }
)

export function prepareOrganizationTeamMemberRemoval(database: DatabaseSync) {
  const scopedAssignments = `
    FROM teamMember AS assignment
    JOIN team AS scopedTeam ON scopedTeam.id = assignment.teamId
    JOIN user AS account ON account.id = assignment.userId
    WHERE scopedTeam.organizationId = ? AND scopedTeam.id = ?
      AND EXISTS (
        SELECT 1 FROM member
        WHERE member.organizationId = scopedTeam.organizationId
          AND member.userId = account.id
      )
  `
  const findAssignment = database.prepare(`
    SELECT assignment.id ${scopedAssignments} AND account.id = ? LIMIT 2
  `)
  const findAssignmentUser = database.prepare(`
    SELECT account.id ${scopedAssignments} AND assignment.id = ?
  `)
  const verifyAbsence = database.prepare(`
    SELECT 1 FROM team AS scopedTeam
    JOIN member ON member.organizationId = scopedTeam.organizationId
    JOIN user AS account ON account.id = member.userId
    WHERE scopedTeam.organizationId = ? AND scopedTeam.id = ?
      AND account.id = ? AND NOT EXISTS (
        SELECT 1 FROM teamMember AS assignment
        WHERE assignment.id = ?
          OR (assignment.teamId = scopedTeam.id AND assignment.userId = account.id)
      )
  `)
  return {
    readAssignment: ({ organizationId, teamId, userId }: Assignment) => {
      const rows = findAssignment.all(organizationId, teamId, userId)
      if (rows.length === 0) return undefined
      const id = rows[0]?.["id"]
      if (rows.length !== 1 || typeof id !== "string" || !validId(id)) {
        throw new TypeError("Invalid team assignment.")
      }
      return id
    },
    readAssignmentUser: (
      { organizationId, teamId }: TeamScope,
      teamMemberId: string
    ) => {
      const row = findAssignmentUser.get(organizationId, teamId, teamMemberId)
      if (!row) return undefined
      const id = row["id"]
      if (typeof id !== "string" || !validId(id)) {
        throw new TypeError("Invalid team assignment user.")
      }
      return id
    },
    confirmAbsence: (
      { organizationId, teamId, userId }: Assignment,
      teamMemberId: string
    ) =>
      verifyAbsence.get(organizationId, teamId, userId, teamMemberId) !==
      undefined
  }
}

async function readTarget(request: Request): Promise<Target | undefined> {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]
  if (contentType?.trim().toLowerCase() !== "application/json") return undefined
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return undefined
  try {
    const value: unknown = JSON.parse(result.text)
    if (!value || typeof value !== "object" || Object.keys(value).length !== 1)
      return undefined
    if (
      "userId" in value &&
      typeof value.userId === "string" &&
      validId(value.userId)
    )
      return { userId: value.userId }
    if (
      "teamMemberId" in value &&
      typeof value.teamMemberId === "string" &&
      validId(value.teamMemberId)
    )
      return { teamMemberId: value.teamMemberId }
    return undefined
  } catch {
    return undefined
  }
}

const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function providerFailure(cause: unknown, attempted: boolean) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_TEAM" ||
      code === "TEAM_NOT_FOUND" ||
      code === "ORGANIZATION_NOT_FOUND"
    )
      return organizationResponse(404, "NOT_FOUND")
    if (code === "YOU_ARE_NOT_ALLOWED_TO_REMOVE_A_TEAM_MEMBER")
      return organizationResponse(403, "FORBIDDEN")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return attempted ? unconfirmed() : organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationTeamMemberRemove({
  readSession,
  hasScopedTeam,
  hasPermission,
  readOwnTeams,
  readAssignment,
  readAssignmentUser,
  removeTeamMember,
  confirmAbsence,
  serialize
}: ReturnType<typeof prepareOrganizationTeamMemberRemoval> & {
  readonly readSession: ReadSession
  readonly hasScopedTeam: ReturnType<typeof prepareOrganizationTeamRenameScope>
  readonly hasPermission: HasPermission
  readonly readOwnTeams: ReturnType<typeof prepareOrganizationUserTeams>
  readonly removeTeamMember: RemoveTeamMember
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
    const { pathname, search } = new URL(request.url)
    const [organizationId, teamId, extra] = pathname
      .slice(removalPath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "POST" ||
      !pathname.startsWith(`${removalPath}/`) ||
      extra !== undefined ||
      !organizationId ||
      !validId(organizationId) ||
      !teamId ||
      !validId(teamId)
    )
      return organizationResponse(404, "NOT_FOUND")
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const target = await readTarget(request)
    if (!target) return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    const scope = { organizationId, teamId }
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.session.userId !== actor.user.id)
          return organizationResponse(401, "UNAUTHENTICATED")
        if (!hasScopedTeam(scope, actor.user.id))
          return organizationResponse(404, "NOT_FOUND")
        // Do not disclose whether a target has an assignment before authorization.
        const { success } = await hasPermission({
          headers,
          body: { organizationId, permissions: { member: ["delete"] } }
        })
        if (success === false) return organizationResponse(403, "FORBIDDEN")
        if (success !== true) return organizationResponse(503, "UNAVAILABLE")
        let userId: string | undefined
        if ("teamMemberId" in target) {
          // Roster-row writes use the same live scoped assignment gate as the roster read.
          const ownTeams = readOwnTeams(organizationId, actor.user.id)
          if (!ownTeams?.some(({ id }) => id === teamId))
            return organizationResponse(404, "NOT_FOUND")
          userId = readAssignmentUser(scope, target.teamMemberId)
        } else {
          userId = target.userId
        }
        if (userId === undefined) return organizationResponse(404, "NOT_FOUND")
        const body = { ...scope, userId }
        const teamMemberId = readAssignment(body)
        if (
          teamMemberId === undefined ||
          ("teamMemberId" in target && teamMemberId !== target.teamMemberId)
        )
          return organizationResponse(404, "NOT_FOUND")

        let result: unknown
        try {
          // Better Auth reauthorizes the exact pair; it does not compare-delete by assignment ID.
          // The fixture queue keeps these reads and the provider call ordered with local writes.
          result = await removeTeamMember({ headers, body })
        } catch (cause) {
          return providerFailure(cause, true)
        }
        try {
          if (
            Option.isNone(decodeReceipt(result)) ||
            !confirmAbsence(body, teamMemberId)
          )
            return unconfirmed()
          return Response.json(
            { ...body, teamMemberId, action: "remove" },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // A provider write may already have committed. Do not retry or roll back.
          return unconfirmed()
        }
      })
    } catch (cause) {
      return providerFailure(cause, false)
    }
  }
}
