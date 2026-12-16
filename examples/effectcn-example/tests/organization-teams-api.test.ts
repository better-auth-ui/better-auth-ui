import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const catalogue = (id: string) => `${settings}/teams/${id}`
const ownTeams = (id: string) => `${settings}/user-teams/${id}`
const setup = {
  port: 0,
  database: "fixture",
  enableOrganizationSettings: true
} as const
const notFound = { code: "NOT_FOUND" }
const grants = (permitted: boolean) => ({
  createTeam: permitted,
  updateTeam: permitted,
  deleteTeam: permitted,
  addTeamMember: permitted,
  removeTeamMember: permitted
})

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

async function signup(client: Caller, username: string) {
  const email = `${username}@example.test`
  const signed = await client.send("/api/auth/sign-up/email", {
    name: username,
    username,
    email,
    password: fixture.password
  })
  expect(signed.status).toBe(200)
  const { user } = (await signed.json()) as { user: { id: string } }
  return { id: user.id, email }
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

test.each([false, true])(
  "keeps the catalogue disabled regardless of the user team read opt-in: %s",
  async (enableUserTeams) => {
    const server = await startExample({
      ...setup,
      ...(enableUserTeams && { enableOrganizationTeams: true })
    })
    try {
      expect(Boolean(server.organizationTeamFixture)).toBe(enableUserTeams)
      const client = caller(server.origin)
      await signup(client, "catalogueoptout")
      const org = await create(client, "catalogue-optout")
      await expectPrivate(await client.send(catalogue(org)), 404, notFound)
      await expectPrivate(
        await client.send(`${catalogue(org)}?enabled=true`),
        404,
        notFound
      )
      await expectPrivate(
        await client.send(ownTeams(org)),
        enableUserTeams ? 200 : 404,
        enableUserTeams ? { organizationId: org, teams: [] } : notFound
      )
    } finally {
      await server.close()
    }
  }
)

test("requires the disposable Teams fixture for catalogue opt-in", async () => {
  const options = {
    ...setup,
    enableOrganizationTeamAdministration: true
  } as const
  await expect(
    startExample(options).then((server) => server.close())
  ).rejects.toThrow(
    "Team administration requires the disposable organization teams fixture."
  )
})

test("lists the opened organization's teams for members and reflects live role and membership loss without changing selection", async () => {
  let otp: string | undefined
  const options = {
    ...setup,
    enableOrganizationTeams: true,
    enableOrganizationTeamAdministration: true,
    captureVerificationOtp: (code: string) => {
      otp = code
    }
  } as const
  const server = await startExample(options)
  try {
    const owner = caller(server.origin)
    const reader = caller(server.origin)
    const ownerUser = await signup(owner, "teamscatalogueowner")
    const readerUser = await signup(reader, "teamscataloguereader")
    const opened = await create(owner, "catalogue-opened")
    await expectPrivate(await owner.send(catalogue(opened)), 200, {
      organizationId: opened,
      teams: [],
      capabilities: grants(true)
    })
    const otpPath = "/api/auth/email-otp/send-verification-otp"
    const sent = await reader.send(otpPath, {
      email: readerUser.email,
      type: "email-verification"
    })
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!otp) throw new Error("Missing synthetic verification code")
    const verified = await reader.send("/api/auth/email-otp/verify-email", {
      email: readerUser.email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invited = await owner.send(`${settings}/people/${opened}`, {
      email: readerUser.email
    })
    expect(invited.status).toBe(200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await reader.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { action: "accept", invitationId: invitation.id }
    )
    const selected = await create(reader, "catalogue-selected")
    const teamFixture = server.organizationTeamFixture
    if (!teamFixture) throw new Error("Missing trusted team seed methods")
    const seed = async (
      manager: Caller,
      organizationId: string,
      name: string,
      userId: string
    ) => {
      const headers = manager.sessionHeaders()
      const { id } = await teamFixture.createTeam({
        headers,
        body: { organizationId, name }
      })
      await teamFixture.addTeamMember({
        headers,
        body: { organizationId, teamId: id, userId }
      })
      return { id, name }
    }
    const design = await seed(owner, opened, "Design", readerUser.id)
    const research = await seed(owner, opened, "Research", ownerUser.id)
    const other = await seed(reader, selected, "Other org", readerUser.id)
    await teamFixture.setActiveTeam({
      headers: reader.sessionHeaders(),
      body: { teamId: other.id }
    })
    const before = await selection(reader)
    expect(before.slice(0, 2)).toStrictEqual([selected, other.id])
    const readerTeams = [
      { ...design, canListMembers: true },
      { ...research, canListMembers: false }
    ]
    await expectPrivate(await reader.send(catalogue(opened)), 200, {
      organizationId: opened,
      teams: readerTeams,
      capabilities: grants(false)
    })
    await expectPrivate(await owner.send(catalogue(opened)), 200, {
      organizationId: opened,
      teams: [
        { ...design, canListMembers: false },
        { ...research, canListMembers: true }
      ],
      capabilities: grants(true)
    })
    await expectPrivate(await reader.send(catalogue(selected)), 200, {
      organizationId: selected,
      teams: [{ ...other, canListMembers: true }],
      capabilities: grants(true)
    })
    await expectPrivate(await reader.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [design]
    })
    await expectPrivate(await owner.send(catalogue(selected)), 404, notFound)
    const missing = catalogue("missing-org")
    await expectPrivate(await owner.send(missing), 404, notFound)
    const anonymous = caller(server.origin)
    await expectPrivate(await anonymous.send(catalogue(opened)), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectPrivate(
      await reader.send(`${catalogue(opened)}?organizationId=${selected}`),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectPrivate(
      await reader.send(catalogue(opened), { name: "not a write route" }),
      404,
      notFound
    )
    await expectPrivate(
      await reader.send(catalogue(opened), undefined, {
        Origin: "https://foreign.example.test"
      }),
      403,
      { code: "FORBIDDEN" }
    )
    for (const path of [
      `/api/auth/organization/list-teams?organizationId=${opened}`,
      `/api/auth/organization/list-team-members?teamId=${design.id}`
    ]) {
      const response = await reader.send(path)
      expect(response.status).toBe(404)
      await response.body?.cancel()
    }
    const people = await owner.send(`${settings}/people/${opened}`)
    expect(people.status).toBe(200)
    const { members } = (await people.json()) as {
      members: { id: string; email: string; role: string }[]
    }
    const target = members.find(({ email }) => email === readerUser.email)
    if (!target) throw new Error("Missing opened membership")
    expect(target.role).toBe("member")
    const rolePath = `${settings}/people/${opened}/member-roles/${target.id}`
    for (const [role, permitted] of [
      ["admin", true],
      ["member", false]
    ] as const) {
      await expectPrivate(await owner.send(rolePath, { roles: [role] }), 200, {
        organizationId: opened,
        memberId: target.id,
        roles: [role]
      })
      await expectPrivate(await reader.send(catalogue(opened)), 200, {
        organizationId: opened,
        teams: readerTeams,
        capabilities: grants(permitted)
      })
    }
    expect(await selection(reader)).toStrictEqual(before)
    await expectPrivate(await reader.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [design]
    })
    await expectPrivate(
      await reader.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(await reader.send(catalogue(opened)), 404, notFound)
    await expectPrivate(await reader.send(ownTeams(opened)), 404, notFound)
  } finally {
    await server.close()
  }
})
