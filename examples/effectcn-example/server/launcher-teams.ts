import { Schema } from "effect"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

type Dispatch = (request: Request) => Promise<Response>

const reads = new Set([
  "teams",
  "user-teams",
  "team-roster",
  "team-member-candidates"
])
const writes = new Set([
  "team-create",
  "team-rename",
  "team-removal",
  "team-member-add",
  "team-member-remove"
])
const validId = /^[\w-]{1,128}$/u

const team = Schema.Struct({
  id: Schema.NonEmptyString,
  organizationId: Schema.NonEmptyString,
  name: Schema.NonEmptyString
})
const assignment = Schema.Struct({
  id: Schema.NonEmptyString,
  teamId: Schema.NonEmptyString,
  userId: Schema.NonEmptyString
})
const membersPage = Schema.Struct({
  total: Schema.Number,
  members: Schema.Array(
    Schema.Struct({
      organizationId: Schema.NonEmptyString,
      userId: Schema.NonEmptyString,
      user: Schema.Struct({
        id: Schema.NonEmptyString,
        name: Schema.String,
        email: Schema.NonEmptyString
      })
    })
  )
})

const notFound = () => organizationResponse(404, "NOT_FOUND")
const unavailable = () => organizationResponse(503, "UNAVAILABLE")
const unconfirmed = () => organizationResponse(503, "UNCONFIRMED")
const invalid = () => organizationResponse(400, "INVALID_INPUT")
const forbidden = () => organizationResponse(403, "FORBIDDEN")
const success = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: privateOrganizationHeaders })

class TeamFailureError extends Error {
  readonly response: Response

  constructor(response: Response) {
    super("Team request failed")
    this.name = "TeamFailureError"
    this.response = response
  }
}

function providerFailure(status: number, data: unknown) {
  if (status === 401) return organizationResponse(401, "UNAUTHENTICATED")
  if (data && typeof data === "object" && "code" in data) {
    switch (data.code) {
      case "YOU_ARE_NOT_ALLOWED_TO_ACCESS_THIS_ORGANIZATION":
      case "YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION":
      case "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION":
      case "USER_IS_NOT_A_MEMBER_OF_THE_TEAM":
      case "ORGANIZATION_NOT_FOUND":
      case "TEAM_NOT_FOUND": {
        return notFound()
      }
      case "UNABLE_TO_REMOVE_LAST_TEAM": {
        return organizationResponse(409, "LAST_TEAM")
      }
      case "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS": {
        return organizationResponse(409, "TEAM_LIMIT_REACHED")
      }
      case "TEAM_MEMBER_LIMIT_REACHED": {
        return organizationResponse(409, "TEAM_MEMBER_LIMIT_REACHED")
      }
    }
  }
  if (status === 403) return forbidden()
  return unavailable()
}

function teamProvider(
  request: Request,
  dispatch: Dispatch,
  organizationId: string
) {
  const cookies = new Set<string>()
  const origin = new URL(request.url).origin

  async function call(
    endpoint: string,
    options: { query?: Record<string, string>; body?: object } = {}
  ) {
    const url = new URL(`/api/auth/organization/${endpoint}`, origin)
    const headers = new Headers({
      cookie: request.headers.get("cookie") ?? "",
      origin
    })
    if (options.query) {
      url.search = new URLSearchParams(options.query).toString()
    }
    if (options.body) {
      headers.set("content-type", "application/json")
    }

    const response = await dispatch(
      new Request(url, {
        headers,
        ...(options.body && {
          method: "POST",
          body: JSON.stringify(options.body)
        })
      })
    )
    for (const cookie of response.headers.getSetCookie()) {
      cookies.add(cookie)
    }
    const data: unknown = await response.json()
    if (!response.ok) {
      throw new TeamFailureError(providerFailure(response.status, data))
    }
    return data
  }

  async function list(userId?: string) {
    const data = await call("list-user-teams", {
      query: { organizationId, ...(userId && { userId }) }
    })
    if (
      !Schema.is(Schema.Array(team))(data) ||
      data.some((row) => row.organizationId !== organizationId)
    ) {
      throw new TeamFailureError(unavailable())
    }
    return data.map(({ id, name }) => ({ id, name }))
  }

  async function catalogue() {
    const data = await call("list-teams", { query: { organizationId } })
    if (
      !Schema.is(Schema.Array(team))(data) ||
      data.some((row) => row.organizationId !== organizationId)
    ) {
      throw new TeamFailureError(unavailable())
    }
    return data
  }

  async function may(
    permissions:
      | { team: ["create" | "update" | "delete"] }
      | { member: ["update" | "delete"] }
  ) {
    const data = await call("has-permission", {
      body: { organizationId, permissions }
    })
    if (!Schema.is(Schema.Struct({ success: Schema.Boolean }))(data)) {
      throw new TeamFailureError(unavailable())
    }
    return data.success
  }

  async function assignments(teamId: string) {
    const data = await call("list-team-members", { query: { teamId } })
    if (
      !Schema.is(Schema.Array(assignment))(data) ||
      data.some((row) => row.teamId !== teamId)
    ) {
      throw new TeamFailureError(unavailable())
    }
    return data
  }

  async function labels() {
    const result = new Map<string, string>()
    let total: number
    do {
      const data = await call("list-members", {
        query: {
          organizationId,
          limit: "100",
          offset: String(result.size),
          sortBy: "userId",
          sortDirection: "asc"
        }
      })
      if (!Schema.is(membersPage)(data)) {
        throw new TeamFailureError(unavailable())
      }
      total = data.total
      if (data.members.length === 0 && result.size < total) {
        throw new TeamFailureError(unavailable())
      }
      for (const row of data.members) {
        if (
          row.organizationId !== organizationId ||
          row.user.id !== row.userId ||
          result.has(row.userId)
        ) {
          throw new TeamFailureError(unavailable())
        }
        result.set(row.userId, row.user.name || row.user.email)
      }
    } while (result.size < total)
    return result
  }

  return { cookies, call, list, catalogue, may, assignments, labels }
}

type Provider = ReturnType<typeof teamProvider>

function page(query: URLSearchParams) {
  const limit = query.get("limit") ?? "20"
  const after = query.get("after")
  if (
    [...query.keys()].some((key) => key !== "limit" && key !== "after") ||
    query.getAll("after").length > 1 ||
    query.getAll("limit").length > 1 ||
    !/^[1-9][0-9]?$/u.test(limit) ||
    Number(limit) > 25 ||
    (after !== null && !validId.test(after))
  ) {
    throw new TeamFailureError(invalid())
  }
  return { limit: Number(limit), after: after ?? "" }
}

async function candidates(
  provider: Provider,
  scope: { organizationId: string; teamId: string },
  query: URLSearchParams
) {
  const { limit, after } = page(query)
  if (!(await provider.may({ member: ["update"] }))) {
    return forbidden()
  }

  const own = (await provider.list()).some((row) => row.id === scope.teamId)
  const assigned = own
    ? new Set(
        (await provider.assignments(scope.teamId)).map((row) => row.userId)
      )
    : undefined
  const labels = await provider.labels()
  const rows = []
  for (const userId of [...labels.keys()].sort()) {
    if (userId <= after) {
      continue
    }
    // Better Auth restricts roster reads to assigned users. Other managers can check each candidate's scoped teams.
    const included =
      assigned?.has(userId) ??
      (await provider.list(userId)).some((row) => row.id === scope.teamId)
    if (included) {
      continue
    }
    rows.push({ userId, label: labels.get(userId) })
    if (rows.length > limit) {
      break
    }
  }
  const nextCursor = rows.length > limit ? rows[limit - 1]?.userId : null
  return success({ ...scope, candidates: rows.slice(0, limit), nextCursor })
}

async function input(request: Request) {
  if (
    request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  ) {
    throw new TeamFailureError(invalid())
  }
  const data: unknown = await request.json().catch(() => null)
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length > 1
  ) {
    throw new TeamFailureError(invalid())
  }
  return data
}

async function handle(
  provider: Provider,
  route: {
    action: string
    organizationId: string
    teamId: string
    request: Request
    query: URLSearchParams
  }
) {
  const { action, organizationId, teamId, request, query } = route
  const scope = { organizationId, teamId }
  if (action === "user-teams") {
    const teams = await provider.list()
    teams.sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
    )
    return success({ organizationId, teams })
  }

  const teams = await provider.catalogue()
  if (teamId && !teams.some((row) => row.id === teamId)) {
    return notFound()
  }

  if (action === "teams") {
    const own = new Set((await provider.list()).map((row) => row.id))
    const [
      createTeam,
      updateTeam,
      deleteTeam,
      addTeamMember,
      removeTeamMember
    ] = await Promise.all([
      provider.may({ team: ["create"] }),
      provider.may({ team: ["update"] }),
      provider.may({ team: ["delete"] }),
      provider.may({ member: ["update"] }),
      provider.may({ member: ["delete"] })
    ])
    return success({
      organizationId,
      teams: teams.map(({ id, name }) => ({
        id,
        name,
        canListMembers: own.has(id)
      })),
      capabilities: {
        createTeam,
        updateTeam,
        deleteTeam,
        addTeamMember,
        removeTeamMember
      }
    })
  }
  if (action === "team-member-candidates") {
    return candidates(provider, scope, query)
  }
  if (action === "team-roster") {
    const roster = await provider.assignments(teamId)
    const labels = await provider.labels()
    const members = roster.map(({ id, userId }) => {
      const label = labels.get(userId)
      if (!label) {
        throw new TeamFailureError(unavailable())
      }
      return { id, label }
    })
    return success({ ...scope, members })
  }

  const body = await input(request)
  if (action === "team-create" || action === "team-rename") {
    if (
      !("name" in body) ||
      typeof body.name !== "string" ||
      !body.name.trim()
    ) {
      return invalid()
    }
    const name = body.name.trim()
    const data = { organizationId, name }
    const result =
      action === "team-create"
        ? await provider.call("create-team", { body: data })
        : await provider.call("update-team", { body: { teamId, data } })
    if (
      !Schema.is(team)(result) ||
      result.organizationId !== organizationId ||
      result.name !== name ||
      (teamId && teamId !== result.id)
    ) {
      return unconfirmed()
    }
    return success(
      { organizationId, team: { id: result.id, name } },
      action === "team-create" ? 201 : 200
    )
  }
  if (action === "team-removal") {
    if (Object.keys(body).length > 0) {
      return invalid()
    }
    const result = await provider.call("remove-team", { body: scope })
    if (
      !Schema.is(
        Schema.Struct({ message: Schema.Literal("Team removed successfully.") })
      )(result)
    ) {
      return unconfirmed()
    }
    return success({ ...scope, action: "remove" })
  }
  if (action === "team-member-add") {
    if (
      !("userId" in body) ||
      typeof body.userId !== "string" ||
      !validId.test(body.userId)
    ) {
      return invalid()
    }
    const userId = body.userId
    const result = await provider.call("add-team-member", {
      body: { ...scope, userId }
    })
    if (
      !Schema.is(assignment)(result) ||
      result.teamId !== teamId ||
      result.userId !== userId
    ) {
      return unconfirmed()
    }
    return success({ ...scope, userId, teamMemberId: result.id, action: "add" })
  }

  const identifier =
    "teamMemberId" in body ? body.teamMemberId : "userId" in body && body.userId
  if (typeof identifier !== "string" || !validId.test(identifier)) {
    return invalid()
  }
  if (!(await provider.may({ member: ["delete"] }))) {
    return forbidden()
  }
  const roster = await provider.assignments(teamId)
  const target = roster.find(
    (row) =>
      ("teamMemberId" in body && row.id === body.teamMemberId) ||
      ("userId" in body && row.userId === body.userId)
  )
  if (!target) {
    return notFound()
  }
  const userId = target.userId
  const result = await provider.call("remove-team-member", {
    body: { ...scope, userId }
  })
  if (
    !Schema.is(
      Schema.Struct({
        message: Schema.Literal("Team member removed successfully.")
      })
    )(result)
  ) {
    return unconfirmed()
  }
  return success({
    ...scope,
    userId,
    teamMemberId: target.id,
    action: "remove"
  })
}

export async function launcherTeams(
  request: Request,
  dispatch: Dispatch
): Promise<Response | undefined> {
  const { pathname, searchParams } = new URL(request.url)
  const prefix = `${organizationSettingsApiPath}/`
  if (!pathname.startsWith(prefix)) {
    return undefined
  }
  const [action, organizationId, teamId, extra] = pathname
    .slice(prefix.length)
    .split("/")
  if (!action || (!reads.has(action) && !writes.has(action))) {
    return undefined
  }

  const needsTeam =
    action !== "teams" && action !== "user-teams" && action !== "team-create"
  if (
    request.method !== (reads.has(action) ? "GET" : "POST") ||
    !organizationId ||
    !validId.test(organizationId) ||
    extra !== undefined ||
    (needsTeam ? !teamId || !validId.test(teamId) : teamId !== undefined)
  ) {
    return notFound()
  }
  if (action !== "team-member-candidates" && searchParams.size > 0) {
    return invalid()
  }

  const provider = teamProvider(request, dispatch, organizationId)
  let response: Response
  try {
    response = await handle(provider, {
      action,
      organizationId,
      teamId: teamId ?? "",
      request,
      query: searchParams
    })
  } catch (error) {
    response =
      error instanceof TeamFailureError ? error.response : unavailable()
  }
  for (const cookie of provider.cookies) {
    response.headers.append("set-cookie", cookie)
  }
  return response
}
