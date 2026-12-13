import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationTeamRename } from "../server/organization-team-rename.ts"

const settings = "/api/auth/organization-settings"
const renameTeam = (org: string, team: string) =>
  `${settings}/team-rename/${org}/${team}`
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
  users: readonly string[]
) {
  const provider = site.organizationTeamFixture
  if (!provider) throw new Error("Missing in-process team fixture")
  const headers = manager.sessionHeaders()
  const team = await provider.createTeam({
    headers,
    body: { organizationId, name: "Shared name" }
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
  team: Team,
  mayUpdate: boolean
) {
  await expectPrivate(await client.send(catalogue(organizationId)), 200, {
    organizationId,
    teams: [{ ...team, canListMembers: true }],
    capabilities: {
      createTeam: mayUpdate,
      updateTeam: mayUpdate,
      deleteTeam: mayUpdate,
      addTeamMember: mayUpdate,
      removeTeamMember: mayUpdate
    }
  })
}

async function selection(client: Caller) {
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

test("does not expose rename when only personal team reads are enabled", async () => {
  const site = await startExample(setup)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamrenameoff")
    const org = await createOrganization(owner, "team-rename-off")
    const team = await seedTeam(site, owner, org, [user.id])
    const response = await owner.send(renameTeam(org, team.id), {
      name: "Not renamed"
    })
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: [team]
    })
  } finally {
    await site.close()
  }
})

test("rejects invalid commands and raw provider HTTP without changing the team", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamrenameinvalid")
    const org = await createOrganization(owner, "team-rename-invalid")
    const team = await seedTeam(site, owner, org, [user.id])
    const path = renameTeam(org, team.id)
    const before = await selection(owner)
    for (const input of [
      null,
      [],
      {},
      { name: 12 },
      { name: " \t\n" },
      { name: "x".repeat(4096) },
      { name: "Raw", organizationId: "wrong" },
      { name: "Raw", teamId: "wrong" },
      { name: "Raw", extra: true }
    ]) {
      await expectPrivate(await owner.send(path, input), 400, invalid)
    }
    await expectPrivate(
      await owner.send(
        path,
        { name: "Wrong type" },
        { "Content-Type": "text/plain" }
      ),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?teamId=other`, { name: "No override" }),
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
      await caller(site.origin).send(path, { name: "Anonymous" }),
      401,
      { code: "UNAUTHENTICATED" }
    )
    const raw = await owner.send("/api/auth/organization/update-team", {
      teamId: team.id,
      data: { organizationId: org, name: "Raw provider" }
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectCatalogue(owner, org, team, true)
    expect(await selection(owner)).toStrictEqual(before)
  } finally {
    await site.close()
  }
})

test("renames only the explicitly scoped ID under live provider permission and preserves memberships and session selection", async () => {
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
    const ownerUser = await signup(owner, "teamrenameowner")
    const actorUser = await signup(actor, "teamrenameactor")
    const opened = await createOrganization(owner, "team-rename-opened")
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
    const active = await createOrganization(actor, "team-rename-active")
    const target = await seedTeam(site, owner, opened, [
      ownerUser.id,
      actorUser.id
    ])
    const other = await seedTeam(site, actor, active, [actorUser.id])
    const provider = site.organizationTeamFixture
    if (!provider) throw new Error("Missing in-process team fixture")
    await provider.setActiveTeam({
      headers: actor.sessionHeaders(),
      body: { teamId: other.id }
    })
    const before = await selection(actor)
    expect(before.slice(0, 2)).toStrictEqual([active, other.id])
    expect(target.name).toBe(other.name)
    expect(target.id).not.toBe(other.id)
    const path = renameTeam(opened, target.id)
    await expectPrivate(
      await actor.send(path, { name: "Member denied" }),
      403,
      forbidden
    )
    await expectCatalogue(actor, opened, target, false)
    await expectPrivate(
      await owner.send(renameTeam(active, other.id), {
        name: "Nonmember denied"
      }),
      404,
      notFound
    )
    const people = await owner.send(`${settings}/people/${opened}`)
    expect(people.status).toBe(200)
    const { members } = (await people.json()) as {
      members: { id: string; email: string }[]
    }
    const member = members.find(({ email }) => email === actorUser.email)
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
    await expectCatalogue(actor, opened, target, true)
    await expectCatalogue(actor, active, other, true)
    const beforeRoster = await privateResponse(
      await actor.send(roster(opened, target.id)),
      200
    )
    // This actor has team:update in both organizations; neither mismatched pair is routable.
    for (const mismatch of [
      renameTeam(opened, other.id),
      renameTeam(active, target.id),
      renameTeam(opened, "missing-team")
    ]) {
      await expectPrivate(
        await actor.send(mismatch, { name: "Cross-scope denied" }),
        404,
        notFound
      )
    }
    await expectCatalogue(actor, opened, target, true)
    await expectCatalogue(actor, active, other, true)
    const renamed = { id: target.id, name: "Renamed in opened" }
    await expectPrivate(
      await actor.send(path, { name: " \tRenamed in opened\n " }),
      200,
      { organizationId: opened, team: renamed }
    )
    await expectCatalogue(actor, opened, renamed, true)
    await expectCatalogue(actor, active, other, true)
    await expectPrivate(await actor.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [renamed]
    })
    await expectPrivate(await owner.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [renamed]
    })
    await expectPrivate(
      await actor.send(roster(opened, target.id)),
      200,
      beforeRoster
    )
    await changeRole("member")
    await expectPrivate(
      await actor.send(path, { name: "Demoted denied" }),
      403,
      forbidden
    )
    await expectCatalogue(actor, opened, renamed, false)
    expect(await selection(actor)).toStrictEqual(before)
  } finally {
    await site.close()
  }
})

type RenameDependencies = Parameters<
  typeof createFixtureOrganizationTeamRename
>[0]
const candidate = { organizationId: "opened", id: "team", name: "Support" }
const uncertain = { code: "UNCONFIRMED" }
const outcomes = [
  {
    scenario: "a missing scoped pair",
    scoped: false,
    make: () => Promise.resolve(candidate),
    attempts: 0,
    confirmationAttempts: 0,
    status: 404,
    body: notFound
  },
  {
    scenario: "a receipt missing the team ID",
    scoped: true,
    make: () =>
      Promise.resolve({
        organizationId: candidate.organizationId,
        name: candidate.name
      }),
    attempts: 1,
    confirmationAttempts: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a receipt identifying another team",
    scoped: true,
    make: () => Promise.resolve({ ...candidate, id: "other-team" }),
    attempts: 1,
    confirmationAttempts: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a receipt identifying another organization",
    scoped: true,
    make: () => Promise.resolve({ ...candidate, organizationId: "other-org" }),
    attempts: 1,
    confirmationAttempts: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a receipt with a different name",
    scoped: true,
    make: () => Promise.resolve({ ...candidate, name: "Not requested" }),
    attempts: 1,
    confirmationAttempts: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "an exact receipt not backed by persisted data",
    scoped: true,
    make: () => Promise.resolve(candidate),
    attempts: 1,
    confirmationAttempts: 1,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a provider error with an unknown write outcome",
    scoped: true,
    make: () => Promise.reject(new Error("Unknown outcome")),
    attempts: 1,
    confirmationAttempts: 0,
    status: 503,
    body: uncertain
  }
]

test.each(outcomes)(
  "never retries or reports success for $scenario",
  async ({ scoped, make, attempts, confirmationAttempts, status, body }) => {
    const updateTeam = vi.fn<RenameDependencies["updateTeam"]>(make)
    const hasScopedTeam = vi.fn<RenameDependencies["hasScopedTeam"]>(
      () => scoped
    )
    const confirmTeam = vi.fn<RenameDependencies["confirmTeam"]>(() => false)
    const handler = createFixtureOrganizationTeamRename({
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      hasScopedTeam,
      updateTeam,
      confirmTeam,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const result = await handler(
      new Request(
        `http://127.0.0.1${renameTeam(candidate.organizationId, candidate.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: candidate.name })
        }
      ),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(result, status, body)
    expect(hasScopedTeam).toHaveBeenCalledExactlyOnceWith(
      { organizationId: candidate.organizationId, teamId: candidate.id },
      "actor"
    )
    expect(updateTeam.mock.calls).toStrictEqual(
      attempts
        ? [
            [
              {
                headers: sessionHeaders,
                body: {
                  teamId: candidate.id,
                  data: {
                    organizationId: candidate.organizationId,
                    name: candidate.name
                  }
                }
              }
            ]
          ]
        : []
    )
    expect(confirmTeam.mock.calls).toStrictEqual(
      confirmationAttempts ? [[candidate]] : []
    )
  }
)
