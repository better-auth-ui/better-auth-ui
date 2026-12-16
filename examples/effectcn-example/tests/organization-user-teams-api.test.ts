import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const userTeams = (id: string) => `${settings}/user-teams/${id}`
const sessionPath = "/api/auth/get-session?disableRefresh=true"

function caller(origin: string) {
  const cookies = new Map<string, string>()
  const sessionHeaders = () =>
    new Headers({
      Cookie: [...cookies.values()].join("; ")
    })
  const send = async (path: string, body?: unknown, initial?: HeadersInit) => {
    const headers = sessionHeaders()
    if (body !== undefined) {
      headers.set("Origin", origin)
      headers.set("Content-Type", "application/json")
    }
    new Headers(initial).forEach((value, key) => {
      headers.set(key, value)
    })
    const response = await fetch(`${origin}${path}`, {
      headers,
      ...(body === undefined
        ? {}
        : { method: "POST", body: JSON.stringify(body) }),
      redirect: "manual"
    })
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(";", 1)[0] ?? ""
      cookies.set(pair.slice(0, pair.indexOf("=")), pair)
    }
    return response
  }
  return { send, sessionHeaders }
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

async function signup(client: Caller, label: string) {
  const email = `${label}@example.test`
  const response = await client.send("/api/auth/sign-up/email", {
    email,
    username: label,
    name: label,
    password: fixture.password
  })
  expect(response.status).toBe(200)
  const { user } = (await response.json()) as { user: { id: string } }
  return { id: user.id, email }
}

async function createOrganization(client: Caller, slug: string) {
  const response = await client.send(settings, {
    action: "create",
    name: slug,
    slug
  })
  expect(response.status).toBe(200)
  const { activeOrganizationId } = (await response.json()) as {
    activeOrganizationId: string
  }
  expect(activeOrganizationId).toBeTypeOf("string")
  return activeOrganizationId
}

async function session(client: Caller) {
  const response = await client.send(sessionPath)
  expect(response.status).toBe(200)
  const { session: selected } = (await response.json()) as {
    session: {
      activeOrganizationId: string | null
      activeTeamId: string | null
      updatedAt: string
    }
  }
  return {
    activeOrganizationId: selected.activeOrganizationId,
    activeTeamId: selected.activeTeamId,
    updatedAt: selected.updatedAt
  }
}

test("keeps the Teams read and provider endpoints off for ordinary organization fixtures", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true
  })
  try {
    const signed = caller(server.origin)
    await signup(signed, "defaultteams")
    const organizationId = await createOrganization(signed, "teams-off")
    await expectPrivate(await signed.send(userTeams(organizationId)), 404, {
      code: "NOT_FOUND"
    })
    await expectPrivate(
      await signed.send(`${userTeams(organizationId)}?enabled=true`),
      404,
      { code: "NOT_FOUND" }
    )
    const provider = await signed.send(
      `/api/auth/organization/list-user-teams?organizationId=${organizationId}`
    )
    expect(provider.status).toBe(404)
    await provider.body?.cancel()
  } finally {
    await server.close()
  }
})

test("returns only the signed-in member's persisted teams for the opened organization without changing selection or membership", async () => {
  let otp: string | undefined
  const options = {
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    enableOrganizationTeams: true,
    captureVerificationOtp: (code: string) => {
      otp = code
    }
  } as const
  const server = await startExample(options)
  try {
    const owner = caller(server.origin)
    const ownerUser = await signup(owner, "teamsowner")
    const opened = await createOrganization(owner, "opened-team-org")
    await expectPrivate(await owner.send(userTeams(opened)), 200, {
      organizationId: opened,
      teams: []
    })

    const member = caller(server.origin)
    const memberUser = await signup(member, "teamsmember")
    const sent = await member.send(
      "/api/auth/email-otp/send-verification-otp",
      { email: memberUser.email, type: "email-verification" }
    )
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!otp) throw new Error("Missing fixture verification code")
    const verified = await member.send("/api/auth/email-otp/verify-email", {
      email: memberUser.email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invited = await owner.send(`${settings}/people/${opened}`, {
      email: memberUser.email
    })
    expect(invited.status).toBe(200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await member.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { action: "accept", invitationId: invitation.id }
    )

    const empty = await createOrganization(member, "empty-team-org")
    const selected = await createOrganization(member, "selected-team-org")
    const fixtureTeams = server.organizationTeamFixture
    if (!fixtureTeams)
      throw new Error("Missing trusted organization team seeding")
    const seed = async (
      manager: Caller,
      organizationId: string,
      name: string,
      userId: string
    ) => {
      const headers = manager.sessionHeaders()
      const team = await fixtureTeams.createTeam({
        headers,
        body: { organizationId, name }
      })
      await fixtureTeams.addTeamMember({
        headers,
        body: { organizationId, teamId: team.id, userId }
      })
      return { id: team.id, name }
    }
    const beta = await seed(owner, opened, "Beta", memberUser.id)
    const alpha = await seed(owner, opened, "Alpha", memberUser.id)
    const ownersOnly = await seed(owner, opened, "Owners only", ownerUser.id)
    const elsewhere = await seed(
      member,
      selected,
      "Selected team",
      memberUser.id
    )
    const active = await fixtureTeams.setActiveTeam({
      headers: member.sessionHeaders(),
      body: { teamId: elsewhere.id }
    })
    expect(active?.id).toBe(elsewhere.id)
    const before = await session(member)
    expect(before).toMatchObject({
      activeOrganizationId: selected,
      activeTeamId: elsewhere.id
    })
    const memberships = await member.send(settings)
    expect(memberships.status).toBe(200)
    const beforeMemberships: unknown = await memberships.json()
    for (const [organizationId, teams] of [
      [opened, [alpha, beta]],
      [selected, [elsewhere]],
      [empty, []],
      [opened, [alpha, beta]]
    ] as const) {
      await expectPrivate(await member.send(userTeams(organizationId)), 200, {
        organizationId,
        teams
      })
    }
    await expectPrivate(await owner.send(userTeams(opened)), 200, {
      organizationId: opened,
      teams: [ownersOnly]
    })
    await expectPrivate(await owner.send(userTeams(selected)), 404, {
      code: "NOT_FOUND"
    })
    await expectPrivate(
      await owner.send(userTeams("missing-organization")),
      404,
      { code: "NOT_FOUND" }
    )
    await expectPrivate(
      await caller(server.origin).send(userTeams(opened)),
      401,
      { code: "UNAUTHENTICATED" }
    )
    await expectPrivate(
      await member.send(`${userTeams(opened)}?userId=${ownerUser.id}`),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectPrivate(
      await member.send(userTeams(opened), { teamId: beta.id }),
      404,
      { code: "NOT_FOUND" }
    )
    await expectPrivate(
      await member.send(userTeams(opened), undefined, {
        Origin: "http://cross-origin.example.test"
      }),
      403,
      { code: "FORBIDDEN" }
    )
    for (const [path, body] of [
      [
        `/api/auth/organization/list-user-teams?organizationId=${opened}`,
        undefined
      ],
      [
        "/api/auth/organization/create-team",
        { organizationId: opened, name: "No public create" }
      ],
      ["/api/auth/organization/set-active-team", { teamId: beta.id }]
    ] as const) {
      const response = await member.send(path, body)
      expect(response.status).toBe(404)
      expect(response.headers.has("Set-Cookie")).toBe(false)
      await response.body?.cancel()
    }
    expect(await session(member)).toStrictEqual(before)
    await expectPrivate(await member.send(settings), 200, beforeMemberships)
    await expectPrivate(
      await member.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(await member.send(userTeams(opened)), 404, {
      code: "NOT_FOUND"
    })
  } finally {
    await server.close()
  }
})

const launch = async (options: Parameters<typeof startExample>[0]) => {
  const server = await startExample(options)
  await server.close()
}

test("rejects team enablement without explicit loopback organization settings", async () => {
  const config = {
    port: 0,
    database: "fixture",
    enableOrganizationTeams: true
  } as const
  await expect(launch(config)).rejects.toThrow(
    "Organization teams require the disposable loopback organization fixture."
  )
  await expect(
    launch({
      ...config,
      enableOrganizationSettings: true,
      publicOrigin: "https://example.test"
    })
  ).rejects.toThrow(
    "Organization settings require the disposable loopback fixture."
  )
})
