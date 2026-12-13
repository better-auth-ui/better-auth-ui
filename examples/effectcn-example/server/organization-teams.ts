import { APIError } from "better-auth/api"
import { Schema } from "effect"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationUserTeams } from "./organization-user-teams.ts"

const cataloguePath = `${organizationSettingsApiPath}/teams`

export const isOrganizationTeamsPath = (path: string) =>
  path === cataloguePath || path.startsWith(`${cataloguePath}/`)

type TeamPermissions =
  | { readonly team: ["create" | "update" | "delete"] }
  | { readonly member: ["update" | "delete"] }

type OrganizationTeamProvider = {
  readonly listOrganizationTeams: (input: {
    readonly headers: Headers
    readonly query: { readonly organizationId: string }
  }) => Promise<unknown>
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: TeamPermissions
    }
  }) => Promise<{ readonly success: unknown }>
}

function hasOrganizationTeamMethods(
  api: object
): api is OrganizationTeamProvider {
  return (
    "listOrganizationTeams" in api &&
    typeof api.listOrganizationTeams === "function" &&
    "hasPermission" in api &&
    typeof api.hasPermission === "function"
  )
}

export function requireOrganizationTeamProvider(
  api: object
): OrganizationTeamProvider {
  if (!hasOrganizationTeamMethods(api)) {
    throw new Error("Organization team catalogue provider is unavailable.")
  }
  return api
}

const providerTeams = Schema.Array(
  Schema.Struct({
    organizationId: Schema.NonEmptyString,
    id: Schema.NonEmptyString,
    name: Schema.NonEmptyString
  })
)

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "YOU_ARE_NOT_ALLOWED_TO_ACCESS_THIS_ORGANIZATION" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION"
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationTeams({
  provider,
  maximumTeams,
  readSession,
  readOwnTeams
}: {
  readonly provider: OrganizationTeamProvider
  readonly maximumTeams?: number | undefined
  readonly readSession: ReadSession
  readonly readOwnTeams: ReturnType<typeof prepareOrganizationUserTeams>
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
    const organizationId = pathname.slice(cataloguePath.length + 1)
    if (
      !checks.exact ||
      request.method !== "GET" ||
      !pathname.startsWith(`${cataloguePath}/`) ||
      !/^[\w-]{1,128}$/u.test(organizationId)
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
      const teams = await provider.listOrganizationTeams({
        headers,
        query: { organizationId }
      })
      if (
        !Schema.is(providerTeams)(teams) ||
        teams.some((team) => team.organizationId !== organizationId)
      ) {
        return organizationResponse(503, "UNAVAILABLE")
      }
      const may = async (permissions: TeamPermissions) => {
        const { success } = await provider.hasPermission({
          headers,
          body: { organizationId, permissions }
        })
        if (typeof success !== "boolean")
          throw new TypeError("Invalid team permission result.")
        return success
      }
      // Provider grants do not authorize a write against a particular team or policy.
      const [create, update, remove, add, unassign] = await Promise.all([
        may({ team: ["create"] }),
        may({ team: ["update"] }),
        may({ team: ["delete"] }),
        may({ member: ["update"] }),
        may({ member: ["delete"] })
      ])
      const ownTeams = readOwnTeams(organizationId, actor.user.id)
      if (ownTeams === null) return organizationResponse(404, "NOT_FOUND")
      // Better Auth requires team membership as well as organization membership to list team members.
      const memberTeamIds = new Set(ownTeams.map((team) => team.id))
      return Response.json(
        {
          organizationId,
          teams: teams.map(({ id, name }) => ({
            id,
            name,
            canListMembers: memberTeamIds.has(id)
          })),
          ...(create &&
            maximumTeams !== undefined && {
              capacity: { teamLimitReached: teams.length >= maximumTeams }
            }),
          capabilities: {
            createTeam: create,
            updateTeam: update,
            deleteTeam: remove,
            addTeamMember: add,
            removeTeamMember: unassign
          }
        },
        { headers: privateOrganizationHeaders }
      )
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
