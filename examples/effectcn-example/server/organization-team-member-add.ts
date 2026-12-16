import { APIError } from "better-auth/api"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationTeamRenameScope } from "./organization-team-rename.ts"

const addPath = `${organizationSettingsApiPath}/team-member-add`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamMemberAddPath = (path: string) =>
  path === addPath || path.startsWith(`${addPath}/`)

type Assignment = {
  readonly organizationId: string
  readonly teamId: string
  readonly userId: string
}
type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>
type AddTeamMember = (input: {
  readonly headers: Headers
  readonly body: Assignment
}) => Promise<unknown>
type Serialize = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

const providerReceipt = Schema.Struct({
  id: Schema.NonEmptyString,
  userId: Schema.NonEmptyString,
  teamId: Schema.NonEmptyString
})

export function prepareOrganizationTeamMemberConfirmation(
  database: DatabaseSync
) {
  const confirm = database.prepare(`
    SELECT 1 FROM teamMember AS assignment
    JOIN team AS scopedTeam ON scopedTeam.id = assignment.teamId
    JOIN member AS membership
      ON membership.organizationId = scopedTeam.organizationId
      AND membership.userId = assignment.userId
    JOIN user AS account ON account.id = assignment.userId
    WHERE scopedTeam.organizationId = ? AND scopedTeam.id = ?
      AND assignment.userId = ? AND assignment.id = ?
  `)
  return (
    { organizationId, teamId, userId }: Assignment,
    teamMemberId: string
  ) => confirm.get(organizationId, teamId, userId, teamMemberId) !== undefined
}

async function readTarget(request: Request) {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]
  if (contentType?.trim().toLowerCase() !== "application/json") return undefined
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return undefined
  try {
    const value: unknown = JSON.parse(result.text)
    if (
      typeof value !== "object" ||
      value === null ||
      Object.keys(value).length !== 1 ||
      !("userId" in value) ||
      typeof value.userId !== "string" ||
      !validId(value.userId)
    )
      return undefined
    return value.userId
  } catch {
    return undefined
  }
}

const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" ||
      code === "TEAM_NOT_FOUND" ||
      code === "ORGANIZATION_NOT_FOUND"
    )
      return organizationResponse(404, "NOT_FOUND")
    if (code === "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_TEAM_MEMBER")
      return organizationResponse(403, "FORBIDDEN")
    if (code === "TEAM_MEMBER_LIMIT_REACHED")
      return organizationResponse(409, "TEAM_MEMBER_LIMIT_REACHED")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return unconfirmed()
}

export function createFixtureOrganizationTeamMemberAdd({
  readSession,
  hasScopedTeam,
  addTeamMember,
  confirmAssignment,
  serialize
}: {
  readonly readSession: ReadSession
  readonly hasScopedTeam: ReturnType<typeof prepareOrganizationTeamRenameScope>
  readonly addTeamMember: AddTeamMember
  readonly confirmAssignment: ReturnType<
    typeof prepareOrganizationTeamMemberConfirmation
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
    const { pathname, search } = new URL(request.url)
    const [organizationId, teamId, extra] = pathname
      .slice(addPath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "POST" ||
      !pathname.startsWith(`${addPath}/`) ||
      extra !== undefined ||
      !organizationId ||
      !validId(organizationId) ||
      !teamId ||
      !validId(teamId)
    )
      return organizationResponse(404, "NOT_FOUND")
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const userId = await readTarget(request)
    if (userId === undefined) return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    const body = { organizationId, teamId, userId }
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.session.userId !== actor.user.id) {
          return organizationResponse(401, "UNAUTHENTICATED")
        }
        if (!hasScopedTeam(body, actor.user.id)) {
          return organizationResponse(404, "NOT_FOUND")
        }
        let result: unknown
        try {
          // Better Auth checks member:update before looking up the target's current
          // organization membership and user identity, even for duplicate adds.
          result = await addTeamMember({ headers, body })
        } catch (cause) {
          return providerFailure(cause)
        }
        try {
          if (
            !Schema.is(providerReceipt)(result) ||
            !validId(result.id) ||
            result.userId !== userId ||
            result.teamId !== teamId ||
            !confirmAssignment(body, result.id)
          )
            return unconfirmed()
          return Response.json(
            { ...body, teamMemberId: result.id, action: "add" },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // An unconfirmed provider call may already have persisted the assignment.
          return unconfirmed()
        }
      })
    } catch {
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
