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

const removalPath = `${organizationSettingsApiPath}/team-removal`
const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)

export const isOrganizationTeamRemovalPath = (path: string) =>
  path === removalPath || path.startsWith(`${removalPath}/`)

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>
type RemoveTeam = (input: {
  readonly headers: Headers
  readonly body: { readonly organizationId: string; readonly teamId: string }
}) => Promise<unknown>
type Serialize = <T>(
  organizationId: string,
  write: () => Promise<T>
) => Promise<T>

const decodeReceipt = Schema.decodeUnknownOption(
  Schema.Struct({ message: Schema.Literal("Team removed successfully.") }),
  { onExcessProperty: "error" }
)

function hasRemovalProvider(
  api: object
): api is { readonly removeTeam: RemoveTeam } {
  return "removeTeam" in api && typeof api.removeTeam === "function"
}

export function requireOrganizationTeamRemovalProvider(api: object) {
  if (!hasRemovalProvider(api)) {
    throw new Error("Organization team removal provider is unavailable.")
  }
  return api.removeTeam
}

export function prepareOrganizationTeamAbsence(database: DatabaseSync) {
  // Confirm the already scoped, unique ID is gone, not just absent in one listing.
  const read = database.prepare("SELECT 1 FROM team WHERE id = ?")
  return (teamId: string) => read.get(teamId) === undefined
}

async function readRemoval(request: Request) {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]
  if (contentType?.trim().toLowerCase() !== "application/json") return false
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return false
  try {
    const value: unknown = JSON.parse(result.text)
    return (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0
    )
  } catch {
    return false
  }
}

const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")

function removalFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (code === "TEAM_NOT_FOUND" || code === "ORGANIZATION_NOT_FOUND")
      return organizationResponse(404, "NOT_FOUND")
    if (code === "UNABLE_TO_REMOVE_LAST_TEAM")
      return organizationResponse(409, "LAST_TEAM")
    if (
      code === "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM" ||
      code === "YOU_ARE_NOT_ALLOWED_TO_DELETE_TEAMS_IN_THIS_ORGANIZATION"
    )
      return organizationResponse(403, "FORBIDDEN")
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return unconfirmed()
}

export function createFixtureOrganizationTeamRemoval({
  readSession,
  hasScopedTeam,
  removeTeam,
  isTeamAbsent,
  serialize
}: {
  readonly readSession: ReadSession
  readonly hasScopedTeam: ReturnType<typeof prepareOrganizationTeamRenameScope>
  readonly removeTeam: RemoveTeam
  readonly isTeamAbsent: ReturnType<typeof prepareOrganizationTeamAbsence>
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
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    if (search || !(await readRemoval(request)))
      return organizationResponse(400, "INVALID_INPUT")

    const headers = checks.sessionHeaders
    const scope = { organizationId, teamId }
    try {
      return await serialize(organizationId, async () => {
        const actor = await readSession(headers)
        if (!actor || actor.session.userId !== actor.user.id) {
          return organizationResponse(401, "UNAUTHENTICATED")
        }
        if (!hasScopedTeam(scope, actor.user.id)) {
          return organizationResponse(404, "NOT_FOUND")
        }
        let result: unknown
        try {
          // Leave team:delete, the acting session's active-team restriction and the last-team policy to Better Auth.
          result = await removeTeam({ headers, body: scope })
        } catch (cause) {
          return removalFailure(cause)
        }
        try {
          if (Option.isNone(decodeReceipt(result)) || !isTeamAbsent(teamId)) {
            return unconfirmed()
          }
          return Response.json(
            { ...scope, action: "remove" },
            { headers: privateOrganizationHeaders }
          )
        } catch {
          // A provider write may already have committed. Do not retry or roll back.
          return unconfirmed()
        }
      })
    } catch {
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
