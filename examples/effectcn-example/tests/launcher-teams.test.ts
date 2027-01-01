import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { expect, it, vi } from "vitest"
import { launcherTeams } from "../server/launcher-teams.ts"
import { neonOptions } from "../server/neon-auth.ts"

const origin = "http://localhost:3456"

async function setup() {
  const auth = betterAuth({
    ...neonOptions({}, vi.fn()),
    baseURL: origin,
    secret: "offline-test-only-9e6241edb014401aa30c7756",
    database: memoryAdapter({
      user: [],
      account: [],
      session: [],
      verification: [],
      organization: [],
      member: [],
      invitation: [],
      team: [],
      teamMember: []
    })
  })

  function request(path: string, options: { cookie: string; body?: unknown }) {
    const { cookie, body } = options
    return new Request(`${origin}/api/auth/${path}`, {
      headers: { origin, cookie, "content-type": "application/json" },
      ...(body !== undefined && { method: "POST", body: JSON.stringify(body) })
    })
  }

  async function actor(name: string) {
    const email = `${name}@example.com`
    const signup = await auth.handler(
      request("sign-up/email", {
        cookie: "",
        body: { email, name, password: "test-password-123" }
      })
    )
    expect(signup.status).toBe(200)
    const { user }: { user: { id: string } } = await signup.json()
    const cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ")

    async function organization(path: string, body: unknown) {
      const response = await auth.handler(
        request(`organization/${path}`, { cookie, body })
      )
      expect(response.status).toBe(200)
      const data: { id: string } = await response.json()
      return data.id
    }

    async function teams(path: string, body?: unknown, status = 200) {
      const response = await launcherTeams(
        request(`organization-settings/${path}`, { cookie, body }),
        auth.handler
      )
      expect(response?.status, path).toBe(status)
      expect(response?.headers.get("cache-control")).toBe("no-store")
      const data: unknown = await response?.json()
      return data
    }

    return { email, id: user.id, organization, teams }
  }

  const owner = await actor("Owner")
  const member = await actor("Member")
  const organizationId = await owner.organization("create", {
    name: "Example",
    slug: "example"
  })
  const invitationId = await owner.organization("invite-member", {
    organizationId,
    email: member.email,
    role: "member"
  })
  await member.organization("accept-invitation", { invitationId })
  const teamId = await owner.organization("create-team", {
    organizationId,
    name: "Design"
  })
  return { organizationId, teamId, owner, member, actor }
}

it("projects scoped teams, candidate pages, roster labels and assignment receipts", async () => {
  const { organizationId, teamId, owner, member } = await setup()
  const scope = `${organizationId}/${teamId}`
  const team = { id: teamId, name: "Design" }
  expect(await owner.teams(`teams/${organizationId}`)).toMatchObject({
    organizationId,
    teams: expect.arrayContaining([{ ...team, canListMembers: false }]),
    capabilities: {
      createTeam: true,
      updateTeam: true,
      deleteTeam: true,
      addTeamMember: true,
      removeTeamMember: true
    }
  })
  expect(
    await owner.teams(`team-roster/${scope}`, undefined, 404)
  ).toStrictEqual({
    code: "NOT_FOUND"
  })
  const ordered = [
    { userId: owner.id, label: "Owner" },
    { userId: member.id, label: "Member" }
  ].sort((a, b) => (a.userId < b.userId ? -1 : 1))
  const first = ordered.at(0)?.userId ?? ""
  expect(
    await owner.teams(`team-member-candidates/${scope}?limit=1`)
  ).toStrictEqual({
    organizationId,
    teamId,
    candidates: [ordered[0]],
    nextCursor: first
  })
  expect(
    await owner.teams(`team-member-candidates/${scope}?after=${first}`)
  ).toStrictEqual({
    organizationId,
    teamId,
    candidates: [ordered[1]],
    nextCursor: null
  })
  const assignment = await owner.teams(`team-member-add/${scope}`, {
    userId: owner.id
  })
  expect(assignment).toStrictEqual({
    organizationId,
    teamId,
    userId: owner.id,
    teamMemberId: expect.any(String),
    action: "add"
  })
  expect(await owner.teams(`team-member-candidates/${scope}`)).toStrictEqual({
    organizationId,
    teamId,
    candidates: [{ userId: member.id, label: "Member" }],
    nextCursor: null
  })
  const added = await owner.teams(`team-member-add/${scope}`, {
    userId: member.id
  })
  if (!added || typeof added !== "object" || !("teamMemberId" in added))
    throw new Error("Missing assignment")
  const { teamMemberId } = added
  expect(await member.teams(`user-teams/${organizationId}`)).toStrictEqual({
    organizationId,
    teams: [team]
  })
  expect(await member.teams(`team-roster/${scope}`)).toStrictEqual({
    organizationId,
    teamId,
    members: expect.arrayContaining([{ id: teamMemberId, label: "Member" }])
  })
  expect(
    await owner.teams(`team-member-remove/${scope}`, { teamMemberId })
  ).toStrictEqual({
    organizationId,
    teamId,
    userId: member.id,
    teamMemberId,
    action: "remove"
  })
  expect(await member.teams(`user-teams/${organizationId}`)).toStrictEqual({
    organizationId,
    teams: []
  })
})

it("binds writes to the requested organization, not the active organization or client grants", async () => {
  const { organizationId, teamId, owner, member, actor } = await setup()
  const other = await owner.organization("create", {
    name: "Other",
    slug: "other"
  })
  const outsider = await actor("Outsider")
  const scope = `${organizationId}/${teamId}`
  const wrong = `${other}/${teamId}`
  const before = await owner.teams(`teams/${organizationId}`)
  expect(await member.teams(`teams/${organizationId}`)).toMatchObject({
    capabilities: {
      createTeam: false,
      updateTeam: false,
      deleteTeam: false,
      addTeamMember: false,
      removeTeamMember: false
    }
  })
  expect(await member.teams(`teams/${other}`, undefined, 404)).toStrictEqual({
    code: "NOT_FOUND"
  })
  expect(
    await member.teams(`team-create/${organizationId}`, { name: "No" }, 403)
  ).toStrictEqual({ code: "FORBIDDEN" })
  for (const [route, body] of [
    ["team-member-candidates", undefined],
    ["team-rename", { name: "No" }],
    ["team-member-add", { userId: member.id }],
    ["team-member-remove", { userId: owner.id }],
    ["team-removal", {}]
  ] as const) {
    expect(await member.teams(`${route}/${scope}`, body, 403)).toStrictEqual({
      code: "FORBIDDEN"
    })
    expect(await owner.teams(`${route}/${wrong}`, body, 404)).toStrictEqual({
      code: "NOT_FOUND"
    })
  }
  expect(
    await owner.teams(`team-member-add/${scope}`, { userId: outsider.id }, 404)
  ).toStrictEqual({ code: "NOT_FOUND" })
  expect(
    await owner.teams(
      `team-rename/${scope}`,
      { name: "No", organizationId: other },
      400
    )
  ).toStrictEqual({ code: "INVALID_INPUT" })
  expect(await owner.teams(`teams/${organizationId}`)).toStrictEqual(before)
  expect(await member.teams(`user-teams/${organizationId}`)).toStrictEqual({
    organizationId,
    teams: []
  })
  expect(
    await owner.teams(
      `team-create/${organizationId}`,
      { name: " Studio " },
      201
    )
  ).toStrictEqual({
    organizationId,
    team: { name: "Studio", id: expect.any(String) }
  })
  expect(
    await owner.teams(`team-rename/${scope}`, { name: " New " })
  ).toStrictEqual({
    organizationId,
    team: { id: teamId, name: "New" }
  })
  expect(await owner.teams(`team-removal/${scope}`, {})).toStrictEqual({
    organizationId,
    teamId,
    action: "remove"
  })
  expect(await owner.teams(`teams/${organizationId}`)).toMatchObject({
    teams: expect.not.arrayContaining([expect.objectContaining({ id: teamId })])
  })
})

it("leaves unrelated paths alone and rejects anonymous team reads", async () => {
  const dispatch = vi.fn<(request: Request) => Promise<Response>>(() =>
    Promise.resolve(Response.json({}, { status: 401 }))
  )
  expect(
    await launcherTeams(new Request(`${origin}/api/auth/get-session`), dispatch)
  ).toBeUndefined()
  expect(dispatch).not.toHaveBeenCalled()
  const result = await launcherTeams(
    new Request(`${origin}/api/auth/organization-settings/teams/org`),
    dispatch
  )
  expect(result?.status).toBe(401)
  expect(await result?.json()).toStrictEqual({ code: "UNAUTHENTICATED" })
})
