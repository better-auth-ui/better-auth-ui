import { APIError } from "better-auth/api"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationTeamCreate } from "../server/organization-team-create.ts"

const settings = "/api/auth/organization-settings"
const createTeam = (organizationId: string) =>
  `${settings}/team-create/${organizationId}`
const catalogue = (organizationId: string) =>
  `${settings}/teams/${organizationId}`
const ownTeams = (organizationId: string) =>
  `${settings}/user-teams/${organizationId}`
const setup = {
  port: 0,
  database: "fixture",
  enableOrganizationSettings: true,
  enableOrganizationTeams: true
} as const
const optedIn = {
  ...setup,
  enableOrganizationTeamAdministration: true
} as const
const notFound = { code: "NOT_FOUND" }
const forbidden = { code: "FORBIDDEN" }
const invalid = { code: "INVALID_INPUT" }

type Team = { readonly id: string; readonly name: string }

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

async function privateResponse(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
  return (await response.json()) as unknown
}

async function expectPrivate(
  response: Response,
  status: number,
  body: unknown
) {
  expect(await privateResponse(response, status)).toStrictEqual(body)
}

async function signup(client: Caller, username: string) {
  const email = `${username}@example.test`
  const signed = await client.send("/api/auth/sign-up/email", {
    name: username,
    email,
    username,
    password: fixture.password
  })
  expect(signed.status).toBe(200)
  const { user } = (await signed.json()) as { user: { id: string } }
  return { email, id: user.id }
}

async function createOrganization(client: Caller, slug: string) {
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

async function expectCatalogue(
  client: Caller,
  organizationId: string,
  teams: readonly (Team & { readonly canListMembers: boolean })[],
  manage: boolean,
  teamLimitReached?: boolean
) {
  await expectPrivate(await client.send(catalogue(organizationId)), 200, {
    organizationId,
    teams,
    ...(teamLimitReached !== undefined && { capacity: { teamLimitReached } }),
    capabilities: {
      createTeam: manage,
      updateTeam: manage,
      deleteTeam: manage,
      addTeamMember: manage,
      removeTeamMember: manage
    }
  })
}

async function readSelection(client: Caller) {
  const response = await client.send(
    "/api/auth/get-session?disableRefresh=true"
  )
  expect(response.status).toBe(200)
  const { session } = (await response.json()) as {
    session: {
      activeOrganizationId: string | null
      activeTeamId: string | null
      updatedAt: string
    }
  }
  return [session.activeOrganizationId, session.activeTeamId, session.updatedAt]
}

async function expectCreated(
  response: Response,
  organizationId: string,
  name: string
) {
  const body = await privateResponse(response, 201)
  const { team } = body as { team: Team }
  expect(team.id).toMatch(/^[\w-]{1,128}$/u)
  expect(body).toStrictEqual({ organizationId, team: { id: team.id, name } })
  return { id: team.id, name }
}

test.each([0, 1])(
  "enforces maximumTeams=%s after current authorization and isolates other organizations",
  async (maximumTeams) => {
    let otp: string | undefined
    const options = {
      ...optedIn,
      maximumTeams,
      captureVerificationOtp: (code: string) => {
        otp = code
      }
    }
    const site = await startExample(options)
    try {
      const owner = caller(site.origin)
      const member = caller(site.origin)
      const guest = caller(site.origin)
      await signup(owner, "teamcapacityowner")
      const { email } = await signup(member, "teamcapacitymember")
      await signup(guest, "teamcapacityguest")
      const opened = await createOrganization(owner, "team-capacity-opened")
      const active = await createOrganization(owner, "team-capacity-active")
      expect(
        (
          await member.send("/api/auth/email-otp/send-verification-otp", {
            email,
            type: "email-verification"
          })
        ).status
      ).toBe(200)
      if (!otp) throw new Error("Missing synthetic OTP")
      expect(
        (await member.send("/api/auth/email-otp/verify-email", { email, otp }))
          .status
      ).toBe(200)
      const invited = await owner.send(`${settings}/people/${opened}`, {
        email
      })
      expect(invited.status).toBe(200)
      const {
        invitation: { id }
      } = (await invited.json()) as { invitation: { id: string } }
      await expectPrivate(
        await member.send(`${settings}/user-invitations/accept`, {
          invitationId: id
        }),
        200,
        { action: "accept", invitationId: id }
      )
      const selection = await readSelection(owner)
      expect(selection[0]).toBe(active)
      await expectCatalogue(owner, opened, [], true, maximumTeams === 0)
      const persisted = []
      const requests =
        maximumTeams > 0
          ? await Promise.all(
              ["First", "Second"].map(async (name) => ({
                name,
                response: await owner.send(createTeam(opened), { name })
              }))
            )
          : []
      expect(
        requests.map(({ response }) => response.status).sort((a, b) => a - b)
      ).toStrictEqual(maximumTeams > 0 ? [201, 409] : [])
      for (const { name, response } of requests) {
        if (response.status === 201) {
          const team = await expectCreated(response, opened, name)
          persisted.push({ ...team, canListMembers: false })
        } else {
          await expectPrivate(response, 409, { code: "TEAM_LIMIT_REACHED" })
        }
      }
      await expectPrivate(
        await member.send(createTeam(opened), { name: "Denied" }),
        403,
        forbidden
      )
      await expectPrivate(
        await guest.send(createTeam(opened), { name: "Outside" }),
        404,
        notFound
      )
      await expectPrivate(
        await caller(site.origin).send(createTeam(opened), {
          name: "Anonymous"
        }),
        401,
        { code: "UNAUTHENTICATED" }
      )
      await expectPrivate(
        await owner.send(createTeam(opened), { name: "Full" }),
        409,
        { code: "TEAM_LIMIT_REACHED" }
      )
      await expectCatalogue(owner, opened, persisted, true, true)
      await expectCatalogue(member, opened, persisted, false)
      await expectCatalogue(owner, active, [], true, maximumTeams === 0)
      await expectPrivate(await owner.send(ownTeams(opened)), 200, {
        organizationId: opened,
        teams: []
      })
      expect(await readSelection(owner)).toStrictEqual(selection)
    } finally {
      await site.close()
    }
  }
)

test.each([-1, 0.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
  "rejects invalid maximumTeams=%s at trusted startup",
  async (maximumTeams) => {
    await expect(
      startExample({ ...optedIn, maximumTeams }).then((site) => site.close())
    ).rejects.toThrow("Maximum teams must be a nonnegative safe integer.")
  }
)

test("requires Teams administration before configuring maximumTeams", async () => {
  await expect(
    startExample({ ...setup, maximumTeams: 0 }).then((site) => site.close())
  ).rejects.toThrow(
    "Maximum teams requires the disposable team administration fixture."
  )
})

test("leaves create off when only the personal teams read is enabled", async () => {
  const server = await startExample(setup)
  try {
    const owner = caller(server.origin)
    await signup(owner, "teamcreateoff")
    const opened = await createOrganization(owner, "team-create-off")
    const denied = await owner.send(createTeam(opened), { name: "Not created" })
    expect(denied.status).toBe(404)
    await expectPrivate(denied, 404, notFound)
    await expectPrivate(await owner.send(catalogue(opened)), 404, notFound)
    await expectPrivate(await owner.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: []
    })
  } finally {
    await server.close()
  }
})

test("rejects invalid commands, including alternate target fields, without creating a team", async () => {
  const server = await startExample(optedIn)
  try {
    const owner = caller(server.origin)
    await signup(owner, "teamcreateinvalid")
    const opened = await createOrganization(owner, "team-create-invalid")
    const path = createTeam(opened)
    const selection = await readSelection(owner)
    const invalidInputs = [
      null,
      [],
      {},
      { name: 42 },
      { name: " \n\t " },
      { name: "x".repeat(4096) },
      { name: "No override", organizationId: "other" },
      { name: "No passthrough", extra: true }
    ]
    for (const input of invalidInputs) {
      await expectPrivate(await owner.send(path, input), 400, invalid)
    }
    await expectPrivate(
      await owner.send(
        path,
        { name: "Wrong content" },
        { "Content-Type": "text/plain" }
      ),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?organizationId=other`, { name: "Query" }),
      400,
      invalid
    )
    await expectPrivate(await owner.send(path), 404, notFound)
    await expectPrivate(
      await owner.send(`${path}/extra`, { name: "Extra path" }),
      404,
      notFound
    )
    await expectPrivate(
      await owner.send(
        path,
        { name: "Cross origin" },
        { Origin: "https://foreign.example.test" }
      ),
      403,
      forbidden
    )
    await expectPrivate(
      await caller(server.origin).send(path, { name: "Anonymous" }),
      401,
      { code: "UNAUTHENTICATED" }
    )
    const raw = await owner.send("/api/auth/organization/create-team", {
      name: "Raw",
      organizationId: opened
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectCatalogue(owner, opened, [], true)
    await expectPrivate(await owner.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: []
    })
    expect(await readSelection(owner)).toStrictEqual(selection)
  } finally {
    await server.close()
  }
})

test("uses current provider grants in the opened organization and never assigns or selects a new team", async () => {
  let otp: string | undefined
  const server = await startExample({
    ...optedIn,
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  try {
    const owner = caller(server.origin)
    const reader = caller(server.origin)
    await signup(owner, "teamcreateowner")
    const actor = await signup(reader, "teamcreateactor")
    const opened = await createOrganization(owner, "team-create-opened")
    const path = createTeam(opened)
    const sent = await reader.send(
      "/api/auth/email-otp/send-verification-otp",
      { email: actor.email, type: "email-verification" }
    )
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!otp) throw new Error("Missing synthetic verification code")
    const verified = await reader.send("/api/auth/email-otp/verify-email", {
      email: actor.email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invited = await owner.send(`${settings}/people/${opened}`, {
      email: actor.email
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
    // The actor owns the active organization, but initially has only member role in the opened one.
    const active = await createOrganization(reader, "team-create-active")
    const fixtureTeams = server.organizationTeamFixture
    if (!fixtureTeams) throw new Error("Missing trusted team fixture")
    const headers = reader.sessionHeaders()
    const activeTeam = await fixtureTeams.createTeam({
      headers,
      body: { organizationId: active, name: "Kept active" }
    })
    await fixtureTeams.addTeamMember({
      headers,
      body: { organizationId: active, teamId: activeTeam.id, userId: actor.id }
    })
    await fixtureTeams.setActiveTeam({
      headers,
      body: { teamId: activeTeam.id }
    })
    const selection = await readSelection(reader)
    const ownerSelection = await readSelection(owner)
    expect(selection.slice(0, 2)).toStrictEqual([active, activeTeam.id])
    await expectPrivate(
      await reader.send(path, { name: "Member denied" }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(createTeam(active), { name: "Nonmember denied" }),
      404,
      notFound
    )
    await expectPrivate(
      await owner.send(createTeam("missing-org"), { name: "Missing org" }),
      404,
      notFound
    )
    await expectCatalogue(owner, opened, [], true)
    await expectCatalogue(
      reader,
      active,
      [{ id: activeTeam.id, name: activeTeam.name, canListMembers: true }],
      true
    )
    const byOwner = await expectCreated(
      await owner.send(path, { name: " \tOwner team\n " }),
      opened,
      "Owner team"
    )
    const people = await owner.send(`${settings}/people/${opened}`)
    expect(people.status).toBe(200)
    const { members } = (await people.json()) as {
      members: { id: string; email: string }[]
    }
    const member = members.find(({ email }) => email === actor.email)
    if (!member) throw new Error("Missing opened membership")
    const rolePath = `${settings}/people/${opened}/member-roles/${member.id}`
    const changeRole = async (role: "admin" | "member") => {
      await expectPrivate(await owner.send(rolePath, { roles: [role] }), 200, {
        organizationId: opened,
        memberId: member.id,
        roles: [role]
      })
    }
    await changeRole("admin")
    await expectCatalogue(
      reader,
      opened,
      [{ ...byOwner, canListMembers: false }],
      true
    )
    const byAdmin = await expectCreated(
      await reader.send(path, { name: "Admin team" }),
      opened,
      "Admin team"
    )
    expect(byOwner.id).not.toBe(byAdmin.id)
    const openedTeams = [byOwner, byAdmin].map(({ id, name }) => ({
      id,
      name,
      canListMembers: false
    }))
    await expectCatalogue(reader, opened, openedTeams, true)
    await changeRole("member")
    await expectPrivate(
      await reader.send(path, { name: "Demoted admin" }),
      403,
      forbidden
    )
    await expectCatalogue(reader, opened, openedTeams, false)
    for (const client of [reader, owner]) {
      await expectPrivate(await client.send(ownTeams(opened)), 200, {
        organizationId: opened,
        teams: []
      })
    }
    expect(await readSelection(reader)).toStrictEqual(selection)
    expect(await readSelection(owner)).toStrictEqual(ownerSelection)
    await expectPrivate(
      await reader.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(
      await reader.send(path, { name: "Former member" }),
      404,
      notFound
    )
    await expectCatalogue(owner, opened, openedTeams, true)
    await expectCatalogue(
      reader,
      active,
      [{ id: activeTeam.id, name: activeTeam.name, canListMembers: true }],
      true
    )
    expect(await readSelection(reader)).toStrictEqual(selection)
  } finally {
    await server.close()
  }
})

type CreateDependencies = Parameters<
  typeof createFixtureOrganizationTeamCreate
>[0]
const candidate = { organizationId: "opened", id: "team", name: "Support" }
const ambiguous = { code: "UNCONFIRMED" }
const receiptCases = [
  {
    scenario: "a receipt without a team ID",
    make: () =>
      Promise.resolve({
        organizationId: candidate.organizationId,
        name: candidate.name
      }),
    confirmAttempts: 0,
    status: 503,
    body: ambiguous
  },
  {
    scenario: "a mismatched organization",
    make: () => Promise.resolve({ ...candidate, organizationId: "other" }),
    confirmAttempts: 0,
    status: 503,
    body: ambiguous
  },
  {
    scenario: "a mismatched name",
    make: () => Promise.resolve({ ...candidate, name: "Unexpected" }),
    confirmAttempts: 0,
    status: 503,
    body: ambiguous
  },
  {
    scenario: "an unpersisted receipt",
    make: () => Promise.resolve(candidate),
    confirmAttempts: 1,
    status: 503,
    body: ambiguous
  },
  {
    scenario: "an unknown provider error",
    make: () => Promise.reject(new Error("Unknown outcome")),
    confirmAttempts: 0,
    status: 503,
    body: ambiguous
  },
  {
    scenario: "a provider limit denial",
    make: () =>
      Promise.reject(
        new APIError("BAD_REQUEST", {
          code: "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS"
        })
      ),
    confirmAttempts: 0,
    status: 409,
    body: { code: "TEAM_LIMIT_REACHED" }
  }
]

test.each(receiptCases)(
  "never retries creation for $scenario",
  async ({ make, confirmAttempts, status, body }) => {
    const provider = vi.fn<CreateDependencies["createTeam"]>(make)
    const confirmTeam = vi.fn<CreateDependencies["confirmTeam"]>(() => false)
    const handler = createFixtureOrganizationTeamCreate({
      createTeam: provider,
      confirmTeam,
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const result = await handler(
      new Request(`http://127.0.0.1${createTeam(candidate.organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: candidate.name })
      }),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(result, status, body)
    expect(provider).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: { organizationId: candidate.organizationId, name: candidate.name }
    })
    expect(confirmTeam.mock.calls).toStrictEqual(
      confirmAttempts ? [[candidate]] : []
    )
  }
)
