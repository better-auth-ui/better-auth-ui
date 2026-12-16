import type { DatabaseSync } from "node:sqlite"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const userTeamsPath = `${organizationSettingsApiPath}/user-teams`

export const isOrganizationUserTeamsPath = (path: string) =>
  path === userTeamsPath || path.startsWith(`${userTeamsPath}/`)

type Team = { readonly id: string; readonly name: string }

type TeamMemberInput = {
  readonly headers: Headers
  readonly body: {
    readonly organizationId: string
    readonly teamId: string
    readonly userId: string
  }
}

type TeamFixture = {
  readonly createTeam: (input: {
    readonly headers: Headers
    readonly body: { readonly organizationId: string; readonly name: string }
  }) => Promise<Team>
  readonly addTeamMember: (input: TeamMemberInput) => Promise<unknown>
  readonly removeTeamMember: (input: TeamMemberInput) => Promise<{
    readonly message: string
  }>
  readonly setActiveTeam: (input: {
    readonly headers: Headers
    readonly body: { readonly teamId: string }
  }) => Promise<Team | null>
}

function hasTeamFixtureMethods(api: object): api is TeamFixture {
  return (
    "createTeam" in api &&
    typeof api.createTeam === "function" &&
    "addTeamMember" in api &&
    typeof api.addTeamMember === "function" &&
    "removeTeamMember" in api &&
    typeof api.removeTeamMember === "function" &&
    "setActiveTeam" in api &&
    typeof api.setActiveTeam === "function"
  )
}

/** The HTTP server still rejects the provider's team endpoints. */
export function organizationTeamFixtureMethods(api: object): TeamFixture {
  if (!hasTeamFixtureMethods(api))
    throw new Error("Organization team fixture provider is unavailable.")
  return {
    createTeam: api.createTeam,
    addTeamMember: api.addTeamMember,
    removeTeamMember: api.removeTeamMember,
    setActiveTeam: api.setActiveTeam
  }
}

/** Query the provider's disposable SQLite tables; its self-list reads every team of the actor before filtering. */
export function prepareOrganizationUserTeams(database: DatabaseSync) {
  const read = database.prepare(`
    SELECT DISTINCT listed.id, listed.name
    FROM member AS membership
    LEFT JOIN team AS listed
      ON listed.organizationId = membership.organizationId
      AND EXISTS (
        SELECT 1 FROM teamMember AS assignment
        WHERE assignment.teamId = listed.id
          AND assignment.userId = membership.userId
      )
    WHERE membership.organizationId = ? AND membership.userId = ?
    ORDER BY listed.name COLLATE NOCASE, listed.id
  `)
  return (organizationId: string, userId: string): readonly Team[] | null => {
    const rows = read.all(organizationId, userId)
    if (rows.length === 0) return null
    // The outer join distinguishes a member with no teams from a nonmember.
    return rows.flatMap(({ id, name }) => {
      if (id === null && name === null) return []
      if (typeof id !== "string" || typeof name !== "string") {
        throw new TypeError("Invalid fixture team row.")
      }
      return [{ id, name }]
    })
  }
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function createFixtureOrganizationUserTeams({
  readSession,
  readTeams
}: {
  readonly readSession: ReadSession
  readonly readTeams: ReturnType<typeof prepareOrganizationUserTeams>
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
    const organizationId = pathname.slice(userTeamsPath.length + 1)
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${userTeamsPath}/`) ||
      !/^[\w-]{1,128}$/u.test(organizationId)
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (!checks.sessionHeaders.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")
    if (search) return organizationResponse(400, "INVALID_INPUT")

    try {
      const actor = await readSession(checks.sessionHeaders)
      if (!actor || actor.session.userId !== actor.user.id) {
        return organizationResponse(401, "UNAUTHENTICATED")
      }
      const teams = readTeams(organizationId, actor.user.id)
      return teams === null
        ? organizationResponse(404, "NOT_FOUND")
        : Response.json(
            { organizationId, teams },
            { headers: privateOrganizationHeaders }
          )
    } catch {
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
