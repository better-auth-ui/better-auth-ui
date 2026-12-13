import { APIError } from "better-auth/api"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const createPath = `${organizationSettingsApiPath}/team-create`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamCreatePath = (path: string) =>
  path === createPath || path.startsWith(`${createPath}/`)

const teamReceipt = Schema.Struct({
  id: Schema.NonEmptyString,
  organizationId: Schema.NonEmptyString,
  name: Schema.NonEmptyString
})
type TeamReceipt = typeof teamReceipt.Type

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

type CreateTeam = (input: {
  readonly headers: Headers
  readonly body: { readonly organizationId: string; readonly name: string }
}) => Promise<unknown>

type Serialize = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

export function prepareOrganizationTeamConfirmation(database: DatabaseSync) {
  const confirm = database.prepare(`
    SELECT 1 FROM team WHERE organizationId = ? AND id = ? AND name = ?
  `)
  return ({ organizationId, id, name }: TeamReceipt) =>
    confirm.get(organizationId, id, name) !== undefined
}

async function readTeamName(request: Request) {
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
      !("name" in value) ||
      typeof value.name !== "string"
    ) {
      return undefined
    }
    return value.name.trim() || undefined
  } catch {
    return undefined
  }
}

const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function creationFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    // createTeam uses the invitation denial for actors outside the requested organization.
    if (
      code === "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION" ||
      code === "ORGANIZATION_NOT_FOUND"
    )
      return organizationResponse(404, "NOT_FOUND")
    if (code === "YOU_ARE_NOT_ALLOWED_TO_CREATE_TEAMS_IN_THIS_ORGANIZATION")
      return organizationResponse(403, "FORBIDDEN")
    if (code === "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS")
      return organizationResponse(409, "TEAM_LIMIT_REACHED")
    if (cause.status === "UNAUTHORIZED") {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
  }
  return unconfirmed()
}

export function createFixtureOrganizationTeamCreate({
  readSession,
  createTeam,
  confirmTeam,
  serialize
}: {
  readonly readSession: ReadSession
  readonly createTeam: CreateTeam
  readonly confirmTeam: (receipt: TeamReceipt) => boolean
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
    const organizationId = pathname.slice(createPath.length + 1)
    if (
      !checks.exact ||
      request.method !== "POST" ||
      !pathname.startsWith(`${createPath}/`) ||
      !validId(organizationId)
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search) return organizationResponse(400, "INVALID_INPUT")
    const name = await readTeamName(request)
    if (name === undefined) return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.session.userId !== actor.user.id) {
          return organizationResponse(401, "UNAUTHENTICATED")
        }
        let result: unknown
        try {
          // Better Auth is the authority for current membership, team:create and limits.
          result = await createTeam({ headers, body: { organizationId, name } })
        } catch (cause) {
          return creationFailure(cause)
        }
        try {
          if (
            !Schema.is(teamReceipt)(result) ||
            !validId(result.id) ||
            result.organizationId !== organizationId ||
            result.name !== name ||
            !confirmTeam(result)
          ) {
            return unconfirmed()
          }
          return Response.json(
            { organizationId, team: { id: result.id, name } },
            { status: 201, headers: privateOrganizationHeaders }
          )
        } catch {
          // The provider may already have written. Do not retry or guess by name.
          return unconfirmed()
        }
      })
    } catch {
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
