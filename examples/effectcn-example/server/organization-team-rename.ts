import { APIError } from "better-auth/api"
import { Schema } from "effect"
import type { DatabaseSync } from "node:sqlite"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import type { prepareOrganizationTeamConfirmation } from "./organization-team-create.ts"

const renamePath = `${organizationSettingsApiPath}/team-rename`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamRenamePath = (path: string) =>
  path === renamePath || path.startsWith(`${renamePath}/`)

type TeamScope = { readonly organizationId: string; readonly teamId: string }
type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>
type UpdateTeam = (input: {
  readonly headers: Headers
  readonly body: {
    readonly teamId: string
    readonly data: { readonly organizationId: string; readonly name: string }
  }
}) => Promise<unknown>
type Serialize = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

const teamReceipt = Schema.Struct({
  id: Schema.NonEmptyString,
  organizationId: Schema.NonEmptyString,
  name: Schema.NonEmptyString
})

function hasRenameProvider(
  api: object
): api is { readonly updateTeam: UpdateTeam } {
  return "updateTeam" in api && typeof api.updateTeam === "function"
}

export function requireOrganizationTeamRenameProvider(api: object) {
  if (!hasRenameProvider(api)) {
    throw new Error("Organization team rename provider is unavailable.")
  }
  return api.updateTeam
}

export function prepareOrganizationTeamRenameScope(database: DatabaseSync) {
  const read = database.prepare(`
    SELECT 1 FROM team
    JOIN member ON member.organizationId = team.organizationId
    WHERE team.organizationId = ? AND team.id = ? AND member.userId = ?
  `)
  return ({ organizationId, teamId }: TeamScope, userId: string) =>
    read.get(organizationId, teamId, userId) !== undefined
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

function renameFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (code === "TEAM_NOT_FOUND" || code === "ORGANIZATION_NOT_FOUND")
      return organizationResponse(404, "NOT_FOUND")
    if (code === "YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_TEAM")
      return organizationResponse(403, "FORBIDDEN")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return unconfirmed()
}

export function createFixtureOrganizationTeamRename({
  readSession,
  hasScopedTeam,
  updateTeam,
  confirmTeam,
  serialize
}: {
  readonly readSession: ReadSession
  readonly hasScopedTeam: ReturnType<typeof prepareOrganizationTeamRenameScope>
  readonly updateTeam: UpdateTeam
  readonly confirmTeam: ReturnType<typeof prepareOrganizationTeamConfirmation>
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
      .slice(renamePath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      request.method !== "POST" ||
      !pathname.startsWith(`${renamePath}/`) ||
      extra !== undefined ||
      !organizationId ||
      !validId(organizationId) ||
      !teamId ||
      !validId(teamId)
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
        if (!hasScopedTeam({ organizationId, teamId }, actor.user.id)) {
          return organizationResponse(404, "NOT_FOUND")
        }
        let result: unknown
        try {
          // The provider rechecks current team:update for the explicit organization.
          result = await updateTeam({
            headers,
            body: { teamId, data: { organizationId, name } }
          })
        } catch (cause) {
          return renameFailure(cause)
        }
        try {
          if (
            !Schema.is(teamReceipt)(result) ||
            result.id !== teamId ||
            result.organizationId !== organizationId ||
            result.name !== name ||
            !confirmTeam(result)
          ) {
            return unconfirmed()
          }
          return Response.json(
            { organizationId, team: { id: teamId, name } },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // An unconfirmed rename may have persisted. Never retry or infer by name.
          return unconfirmed()
        }
      })
    } catch {
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
