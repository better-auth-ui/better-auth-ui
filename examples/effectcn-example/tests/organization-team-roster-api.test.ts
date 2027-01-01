import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const catalogue = (id: string) => `${settings}/teams/${id}`
const ownTeams = (id: string) => `${settings}/user-teams/${id}`
const roster = (id: string, teamId: string) =>
  `${settings}/team-roster/${id}/${teamId}`
const notFound = { code: "NOT_FOUND" }
const setup = {
  port: 0,
  database: "fixture",
  enableOrganizationSettings: true,
  enableOrganizationTeams: true
} as const

function caller(origin: string) {
  const cookies = new Map<string, string>()
  const sessionHeaders = () =>
    new Headers({ Cookie: [...cookies.values()].join("; ") })
  return {
    sessionHeaders,
    async send(path: string, body?: unknown, extra?: HeadersInit) {
      const headers = sessionHeaders()
      if (body !== undefined) {
        headers.set("Origin", origin)
        headers.set("Content-Type", "application/json")
      }
      new Headers(extra).forEach((value, key) => {
        headers.set(key, value)
      })
      const response = await fetch(`${origin}${path}`, {
        headers,
        ...(body === undefined
          ? {}
          : { method: "POST", body: JSON.stringify(body) }),
        redirect: "manual"
      })
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0] ?? ""
        cookies.set(pair.slice(0, pair.indexOf("=")), pair)
      }
      return response
    }
  }
}

type Caller = ReturnType<typeof caller>

async function expectPrivate(
  response: Response,
  status: number,
  body: unknown
) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
  expect(await response.json()).toStrictEqual(body)
}

async function signup(client: Caller, username: string, name: string) {
  const email = `${username}@example.test`
  const signed = await client.send("/api/auth/sign-up/email", {
    name,
    username,
    email,
    password: fixture.password
  })
  expect(signed.status).toBe(200)
  const { user } = (await signed.json()) as { user: { id: string } }
  return { id: user.id, email, name }
}

async function create(client: Caller, slug: string) {
  const created = await client.send(settings, {
    action: "create",
    name: slug,
    slug
  })
  expect(created.status).toBe(200)
  const { activeOrganizationId } = (await created.json()) as {
    activeOrganizationId: string
  }
  return activeOrganizationId
}

async function selection(client: Caller) {
  const path = "/api/auth/get-session?disableRefresh=true"
  const response = await client.send(path)
  expect(response.status).toBe(200)
  const { session } = (await response.json()) as {
    session: {
      activeOrganizationId: string | null
      activeTeamId: string | null
      updatedAt: string
    }
  }
  const { activeOrganizationId, activeTeamId, updatedAt } = session
  return [activeOrganizationId, activeTeamId, updatedAt]
}

test("does not turn on team rosters when only the switcher read is enabled", async () => {
  const server = await startExample(setup)
  try {
    const owner = caller(server.origin)
    const user = await signup(owner, "rosteroff", "Roster off")
    const org = await create(owner, "roster-off")
    const provider = server.organizationTeamFixture
    expect(provider).toBeDefined()
    if (!provider) throw new Error("Missing trusted fixture seed methods")
    const headers = owner.sessionHeaders()
    const team = await provider.createTeam({
      headers,
      body: { organizationId: org, name: "Own team" }
    })
    await provider.addTeamMember({
      headers,
      body: { organizationId: org, teamId: team.id, userId: user.id }
    })
    await expectPrivate(await owner.send(roster(org, team.id)), 404, notFound)
    await expectPrivate(await owner.send(catalogue(org)), 404, notFound)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: [{ id: team.id, name: team.name }]
    })
  } finally {
    await server.close()
  }
})

test("revokes the opened roster on team-only loss before organization membership is lost", async () => {
  let otp: string | undefined
  const server = await startExample({
    ...setup,
    enableOrganizationTeamAdministration: true,
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  try {
    const owner = caller(server.origin)
    const reader = caller(server.origin)
    const ownerUser = await signup(owner, "rosterowner", "Roster Owner")
    const readerUser = await signup(reader, "rosterreader", "Roster Reader")
    const opened = await create(owner, "roster-opened")
    const sent = await reader.send(
      "/api/auth/email-otp/send-verification-otp",
      {
        email: readerUser.email,
        type: "email-verification"
      }
    )
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!otp) throw new Error("Missing synthetic verification code")
    const verified = await reader.send("/api/auth/email-otp/verify-email", {
      email: readerUser.email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invitationResponse = await owner.send(
      `${settings}/people/${opened}`,
      {
        email: readerUser.email
      }
    )
    expect(invitationResponse.status).toBe(200)
    const { invitation } = (await invitationResponse.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await reader.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { action: "accept", invitationId: invitation.id }
    )
    const active = await create(reader, "roster-active")
    const provider = server.organizationTeamFixture
    if (!provider) throw new Error("Missing trusted fixture seed methods")
    const seed = async (
      manager: Caller,
      organizationId: string,
      name: string,
      users: readonly string[]
    ) => {
      const headers = manager.sessionHeaders()
      const team = await provider.createTeam({
        headers,
        body: { organizationId, name }
      })
      for (const userId of users) {
        await provider.addTeamMember({
          headers,
          body: { organizationId, teamId: team.id, userId }
        })
      }
      return { id: team.id, name }
    }
    const design = await seed(owner, opened, "Design", [
      ownerUser.id,
      readerUser.id
    ])
    const research = await seed(owner, opened, "Research", [ownerUser.id])
    const other = await seed(reader, active, "Other organization", [
      readerUser.id
    ])
    await provider.setActiveTeam({
      headers: reader.sessionHeaders(),
      body: { teamId: other.id }
    })
    const before = await selection(reader)
    expect(before.slice(0, 2)).toStrictEqual([active, other.id])
    const list = {
      organizationId: opened,
      teams: [
        { ...design, canListMembers: true },
        { ...research, canListMembers: false }
      ],
      capabilities: {
        createTeam: false,
        updateTeam: false,
        deleteTeam: false,
        addTeamMember: false,
        removeTeamMember: false
      }
    }
    const personal = { organizationId: opened, teams: [design] }
    await expectPrivate(await reader.send(catalogue(opened)), 200, list)
    await expectPrivate(await reader.send(ownTeams(opened)), 200, personal)

    const response = await reader.send(roster(opened, design.id))
    expect(response.status).toBe(200)
    const copy = (await response.clone().json()) as {
      members: { id: string; label: string }[]
    }
    expect(copy.members.map(({ label }) => label).sort()).toStrictEqual([
      ownerUser.name,
      readerUser.name
    ])
    const ids = copy.members.map(({ id }) => id)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) {
      expect(id).toMatch(/^\S+$/u)
      expect([ownerUser.id, readerUser.id]).not.toContain(id)
    }
    const receipt = {
      organizationId: opened,
      teamId: design.id,
      members: copy.members.map(({ id, label }) => ({ id, label }))
    }
    await expectPrivate(response, 200, receipt)
    for (const path of [
      roster(opened, research.id),
      roster(opened, other.id),
      roster(active, design.id),
      roster("missing-organization", design.id),
      roster(opened, "missing-team"),
      `${settings}/team-roster/${opened}`
    ]) {
      await expectPrivate(await reader.send(path), 404, notFound)
    }
    await expectPrivate(
      await caller(server.origin).send(roster(opened, design.id)),
      401,
      { code: "UNAUTHENTICATED" }
    )
    await expectPrivate(
      await reader.send(`${roster(opened, design.id)}?teamId=${other.id}`),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectPrivate(
      await reader.send(roster(opened, design.id), undefined, {
        Origin: "https://foreign.example.test"
      }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectPrivate(
      await reader.send(roster(opened, design.id), {}),
      404,
      notFound
    )
    const direct = await reader.send(
      `/api/auth/organization/list-team-members?teamId=${design.id}`
    )
    expect(direct.status).toBe(404)
    expect(await direct.text()).toBe("")
    const removal = {
      organizationId: opened,
      teamId: design.id,
      userId: readerUser.id
    }
    const rawRemoval = await owner.send(
      "/api/auth/organization/remove-team-member",
      removal
    )
    expect(rawRemoval.status).toBe(404)
    expect(await rawRemoval.text()).toBe("")
    await expectPrivate(
      await reader.send(roster(opened, design.id)),
      200,
      receipt
    )
    await expectPrivate(await reader.send(catalogue(opened)), 200, list)
    await expectPrivate(await reader.send(ownTeams(opened)), 200, personal)
    expect(await selection(reader)).toStrictEqual(before)

    await expect(
      provider.removeTeamMember({
        headers: owner.sessionHeaders(),
        body: removal
      })
    ).resolves.toStrictEqual({ message: "Team member removed successfully." })
    await expectPrivate(await reader.send(catalogue(opened)), 200, {
      ...list,
      teams: [
        { ...design, canListMembers: false },
        { ...research, canListMembers: false }
      ]
    })
    await expectPrivate(await reader.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: []
    })
    await expectPrivate(
      await reader.send(roster(opened, design.id)),
      404,
      notFound
    )
    await expectPrivate(await owner.send(roster(opened, design.id)), 200, {
      ...receipt,
      members: receipt.members.filter(({ label }) => label === ownerUser.name)
    })
    const people = await owner.send(`${settings}/people/${opened}`)
    expect(people.status).toBe(200)
    expect(await people.json()).toMatchObject({
      organizationId: opened,
      members: expect.arrayContaining([
        expect.objectContaining({ email: readerUser.email, role: "member" })
      ])
    })
    expect(await selection(reader)).toStrictEqual(before)

    await expectPrivate(
      await reader.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(
      await reader.send(roster(opened, design.id)),
      404,
      notFound
    )
    await expectPrivate(await reader.send(catalogue(opened)), 404, notFound)
    await expectPrivate(await reader.send(ownTeams(opened)), 404, notFound)
  } finally {
    await server.close()
  }
})
