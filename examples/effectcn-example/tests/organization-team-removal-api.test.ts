import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationTeamRemoval } from "../server/organization-team-removal.ts"

const settings = "/api/auth/organization-settings"
const removeTeam = (org: string, team: string) =>
  `${settings}/team-removal/${org}/${team}`
const catalogue = (org: string) => `${settings}/teams/${org}`
const ownTeams = (org: string) => `${settings}/user-teams/${org}`
const roster = (org: string, team: string) =>
  `${settings}/team-roster/${org}/${team}`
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
type Site = Awaited<ReturnType<typeof startExample>>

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
  return activeOrganizationId
}

async function seedTeam(
  site: Site,
  manager: Caller,
  organizationId: string,
  name: string,
  users: readonly string[]
) {
  const provider = site.organizationTeamFixture
  if (!provider) throw new Error("Missing in-process team fixture")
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
  return { id: team.id, name: team.name }
}

async function expectCatalogue(
  client: Caller,
  organizationId: string,
  teams: readonly Team[],
  mayDelete: boolean
) {
  await expectPrivate(await client.send(catalogue(organizationId)), 200, {
    organizationId,
    teams: teams.map(({ id, name }) => ({ id, name, canListMembers: true })),
    capabilities: {
      createTeam: mayDelete,
      updateTeam: mayDelete,
      deleteTeam: mayDelete,
      addTeamMember: mayDelete,
      removeTeamMember: mayDelete
    }
  })
}

async function sessionState(client: Caller) {
  const response = await client.send(
    "/api/auth/get-session?disableRefresh=true"
  )
  expect(response.status).toBe(200)
  const { session, user } = (await response.json()) as {
    session: {
      activeOrganizationId: string | null
      activeTeamId: string | null
      updatedAt: string
    }
    user: { id: string }
  }
  return {
    userId: user.id,
    organizationId: session.activeOrganizationId,
    teamId: session.activeTeamId,
    updatedAt: session.updatedAt
  }
}

test("keeps removal off when only the personal teams read is enabled", async () => {
  const site = await startExample(setup)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamremoveoff")
    const org = await createOrganization(owner, "team-remove-off")
    const first = await seedTeam(site, owner, org, "Design", [user.id])
    const second = await seedTeam(site, owner, org, "Research", [user.id])
    const response = await owner.send(removeTeam(org, first.id), {})
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: [first, second]
    })
  } finally {
    await site.close()
  }
})

test("rejects invalid bodies, alternate targets, and raw provider HTTP without deleting a team", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamremoveinvalid")
    const org = await createOrganization(owner, "team-remove-invalid")
    const first = await seedTeam(site, owner, org, "Design", [user.id])
    const second = await seedTeam(site, owner, org, "Research", [user.id])
    const path = removeTeam(org, first.id)
    for (const input of [
      null,
      [],
      "",
      { teamId: second.id },
      { organizationId: org },
      { extra: true }
    ]) {
      await expectPrivate(await owner.send(path, input), 400, invalid)
    }
    await expectPrivate(
      await owner.send(path, {}, { "Content-Type": "text/plain" }),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?teamId=${second.id}`, {}),
      400,
      invalid
    )
    await expectPrivate(await owner.send(path), 404, notFound)
    await expectPrivate(await owner.send(`${path}/extra`, {}), 404, notFound)
    await expectPrivate(
      await owner.send(path, {}, { Origin: "https://foreign.example.test" }),
      403,
      forbidden
    )
    await expectPrivate(await caller(site.origin).send(path, {}), 401, {
      code: "UNAUTHENTICATED"
    })
    const raw = await owner.send("/api/auth/organization/remove-team", {
      organizationId: org,
      teamId: first.id
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectCatalogue(owner, org, [first, second], true)
  } finally {
    await site.close()
  }
})

test("removes only the scoped team and lets the provider enforce permission, active-team and last-team policies", async () => {
  let otp: string | undefined
  const site = await startExample({
    ...optedIn,
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  try {
    const owner = caller(site.origin)
    const actor = caller(site.origin)
    const ownerUser = await signup(owner, "teamremoveowner")
    const actorUser = await signup(actor, "teamremoveactor")
    const opened = await createOrganization(owner, "team-remove-opened")
    const sent = await actor.send("/api/auth/email-otp/send-verification-otp", {
      email: actorUser.email,
      type: "email-verification"
    })
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!otp) throw new Error("Missing synthetic verification code")
    const verified = await actor.send("/api/auth/email-otp/verify-email", {
      email: actorUser.email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invited = await owner.send(`${settings}/people/${opened}`, {
      email: actorUser.email
    })
    expect(invited.status).toBe(200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await actor.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { action: "accept", invitationId: invitation.id }
    )
    const active = await createOrganization(actor, "team-remove-active")
    await expectCatalogue(owner, opened, [], true)
    const members = [ownerUser.id, actorUser.id]
    const target = await seedTeam(site, owner, opened, "Design", members)
    const kept = await seedTeam(site, owner, opened, "Research", members)
    const other = await seedTeam(site, actor, active, "Design", [actorUser.id])
    const provider = site.organizationTeamFixture
    if (!provider) throw new Error("Missing in-process team fixture")
    await provider.setActiveTeam({
      headers: actor.sessionHeaders(),
      body: { teamId: other.id }
    })
    await provider.setActiveTeam({
      headers: owner.sessionHeaders(),
      body: { teamId: target.id }
    })
    const actorBefore = await sessionState(actor)
    const ownerBefore = await sessionState(owner)
    expect(actorBefore).toMatchObject({
      userId: actorUser.id,
      organizationId: active,
      teamId: other.id
    })
    expect(ownerBefore).toMatchObject({
      userId: ownerUser.id,
      organizationId: opened,
      teamId: target.id
    })
    const path = removeTeam(opened, target.id)
    await expectPrivate(await actor.send(path, {}), 403, forbidden)
    await expectCatalogue(actor, opened, [target, kept], false)
    await expectPrivate(await owner.send(path, {}), 403, forbidden)
    await expectPrivate(
      await owner.send(removeTeam(active, other.id), {}),
      404,
      notFound
    )
    const peoplePath = `${settings}/people/${opened}`
    const people = await privateResponse(await owner.send(peoplePath), 200)
    const { members: peopleMembers } = people as {
      members: { id: string; email: string }[]
    }
    const member = peopleMembers.find(({ email }) => email === actorUser.email)
    if (!member) throw new Error("Missing opened membership")
    await expectPrivate(
      await owner.send(`${peoplePath}/member-roles/${member.id}`, {
        roles: ["admin"]
      }),
      200,
      {
        organizationId: opened,
        memberId: member.id,
        roles: ["admin"]
      }
    )
    const peopleBefore = await privateResponse(
      await owner.send(peoplePath),
      200
    )
    const targetRoster = await privateResponse(
      await actor.send(roster(opened, target.id)),
      200
    )
    expect(targetRoster).toMatchObject({
      organizationId: opened,
      teamId: target.id,
      members: expect.arrayContaining([
        expect.objectContaining({ label: "teamremoveowner" }),
        expect.objectContaining({ label: "teamremoveactor" })
      ])
    })
    const keptRoster = await privateResponse(
      await actor.send(roster(opened, kept.id)),
      200
    )
    await expectCatalogue(actor, opened, [target, kept], true)
    await expectCatalogue(actor, active, [other], true)
    for (const mismatch of [
      removeTeam(opened, other.id),
      removeTeam(active, target.id),
      removeTeam(opened, "missing-team")
    ]) {
      await expectPrivate(await actor.send(mismatch, {}), 404, notFound)
    }
    await expectCatalogue(actor, opened, [target, kept], true)
    await expectCatalogue(actor, active, [other], true)
    await expectPrivate(await actor.send(path, {}), 200, {
      organizationId: opened,
      teamId: target.id,
      action: "remove"
    })
    await expectPrivate(await actor.send(path, {}), 404, notFound)
    await expectPrivate(
      await actor.send(roster(opened, target.id)),
      404,
      notFound
    )
    await expectPrivate(
      await owner.send(roster(opened, target.id)),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(roster(opened, kept.id)),
      200,
      keptRoster
    )
    await expectPrivate(await actor.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [kept]
    })
    await expectPrivate(await owner.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [kept]
    })
    await expectPrivate(
      await actor.send(removeTeam(opened, kept.id), {}),
      409,
      { code: "LAST_TEAM" }
    )
    await expectCatalogue(actor, opened, [kept], true)
    await expectCatalogue(actor, active, [other], true)
    await expectPrivate(await owner.send(peoplePath), 200, peopleBefore)
    expect(await sessionState(actor)).toStrictEqual(actorBefore)
    // The locked provider protects the acting session's selected team, but does not clear other sessions.
    expect(await sessionState(owner)).toStrictEqual(ownerBefore)
  } finally {
    await site.close()
  }
})

type RemovalDependencies = Parameters<
  typeof createFixtureOrganizationTeamRemoval
>[0]
const scope = { organizationId: "opened", teamId: "target" }
const receipt = { message: "Team removed successfully." }
const uncertain = { code: "UNCONFIRMED" }
const outcomes = [
  {
    scenario: "a missing scoped pair",
    scoped: false,
    make: () => Promise.resolve(receipt),
    attempts: 0,
    lookupAttempts: 0,
    status: 404,
    body: notFound
  },
  {
    scenario: "a receipt with unexpected fields",
    scoped: true,
    make: () => Promise.resolve({ ...receipt, teamId: "different" }),
    attempts: 1,
    lookupAttempts: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a success receipt while the target still exists",
    scoped: true,
    make: () => Promise.resolve(receipt),
    attempts: 1,
    lookupAttempts: 1,
    status: 503,
    body: uncertain
  },
  {
    scenario: "an unknown provider error",
    scoped: true,
    make: () => Promise.reject(new Error("Unknown outcome")),
    attempts: 1,
    lookupAttempts: 0,
    status: 503,
    body: uncertain
  }
]

test.each(outcomes)(
  "never retries or reports success for $scenario",
  async ({ scoped, make, attempts, lookupAttempts, status, body }) => {
    const provider = vi.fn<RemovalDependencies["removeTeam"]>(make)
    const hasScopedTeam = vi.fn<RemovalDependencies["hasScopedTeam"]>(
      () => scoped
    )
    const isTeamAbsent = vi.fn<RemovalDependencies["isTeamAbsent"]>(() => false)
    const handler = createFixtureOrganizationTeamRemoval({
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      hasScopedTeam,
      removeTeam: provider,
      isTeamAbsent,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const result = await handler(
      new Request(
        `http://127.0.0.1${removeTeam(scope.organizationId, scope.teamId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }
      ),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(result, status, body)
    expect(hasScopedTeam).toHaveBeenCalledExactlyOnceWith(scope, "actor")
    expect(provider.mock.calls).toStrictEqual(
      attempts ? [[{ headers: sessionHeaders, body: scope }]] : []
    )
    expect(isTeamAbsent.mock.calls).toStrictEqual(
      lookupAttempts ? [[scope.teamId]] : []
    )
  }
)
