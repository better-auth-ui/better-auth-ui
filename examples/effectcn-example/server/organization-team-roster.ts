import { APIError } from "better-auth/api"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationUserTeams } from "./organization-user-teams.ts"

const rosterPath = `${organizationSettingsApiPath}/team-roster`
const validId = /^[\w-]{1,128}$/u

export const isOrganizationTeamRosterPath = (path: string) =>
  path === rosterPath || path.startsWith(`${rosterPath}/`)

type RosterProvider = {
  readonly listTeamMembers: (input: {
    readonly headers: Headers
    readonly query: { readonly teamId: string }
  }) => Promise<unknown>
}

function hasRosterProvider(api: object): api is RosterProvider {
  return "listTeamMembers" in api && typeof api.listTeamMembers === "function"
}

export function requireOrganizationTeamRosterProvider(api: object) {
  if (!hasRosterProvider(api)) {
    throw new Error("Organization team roster provider is unavailable.")
  }
  return api
}

const rosterRows = Schema.Array(
  Schema.Struct({
    id: Schema.NonEmptyString,
    teamId: Schema.NonEmptyString,
    userId: Schema.NonEmptyString
  })
)

type RosterRow = (typeof rosterRows.Type)[number]

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

/** Resolve the reference's name-first label only for provider-returned, scoped rows. */
export function prepareOrganizationTeamMemberLabel(database: DatabaseSync) {
  const label = database.prepare(`
    SELECT profile.name, profile.email
    FROM teamMember AS assignment
    JOIN team AS scopedTeam ON scopedTeam.id = assignment.teamId
    JOIN member AS membership
      ON membership.organizationId = scopedTeam.organizationId
      AND membership.userId = assignment.userId
    JOIN user AS profile ON profile.id = membership.userId
    WHERE scopedTeam.organizationId = ? AND scopedTeam.id = ?
      AND assignment.id = ? AND assignment.userId = ?
  `)
  return (organizationId: string, { id, teamId, userId }: RosterRow) => {
    const row = label.get(organizationId, teamId, id, userId)
    const name = row?.["name"]
    const email = row?.["email"]
    if (typeof name !== "string" || typeof email !== "string") {
      throw new TypeError("Invalid scoped team member profile.")
    }
    return name || email || userId
  }
}

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "TEAM_NOT_FOUND" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_TEAM"
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationTeamRoster({
  provider,
  readSession,
  readOwnTeams,
  memberLabel
}: {
  readonly provider: RosterProvider
  readonly readSession: ReadSession
  readonly readOwnTeams: ReturnType<typeof prepareOrganizationUserTeams>
  readonly memberLabel: ReturnType<typeof prepareOrganizationTeamMemberLabel>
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
      .slice(rosterPath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${rosterPath}/`) ||
      extra !== undefined ||
      !organizationId ||
      !validId.test(organizationId) ||
      !teamId ||
      !validId.test(teamId)
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search) return organizationResponse(400, "INVALID_INPUT")

    try {
      const headers = checks.sessionHeaders
      const actor = await readSession(headers)
      if (!actor || actor.session.userId !== actor.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      // The provider takes only teamId. Bind it to the requested organization
      // through the actor's current assignments before asking for any rows.
      const isOwnScopedTeam = () =>
        readOwnTeams(organizationId, actor.user.id)?.some(
          ({ id }) => id === teamId
        )
      if (!isOwnScopedTeam()) return organizationResponse(404, "NOT_FOUND")
      const rows = await provider.listTeamMembers({
        headers,
        query: { teamId }
      })
      if (!isOwnScopedTeam()) return organizationResponse(404, "NOT_FOUND")
      if (
        !Schema.is(rosterRows)(rows) ||
        rows.some((row) => row.teamId !== teamId)
      ) {
        return organizationResponse(503, "UNAVAILABLE")
      }
      const members = rows.map((row) => ({
        id: row.id,
        label: memberLabel(organizationId, row)
      }))
      return Response.json(
        { organizationId, teamId, members },
        { headers: privateOrganizationHeaders }
      )
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
