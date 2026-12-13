import { APIError } from "better-auth/api"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationTeamMemberAdd } from "../server/organization-team-member-add.ts"

const settings = "/api/auth/organization-settings"
const addMember = (org: string, team: string) =>
  `${settings}/team-member-add/${org}/${team}`
const catalogue = (org: string) => `${settings}/teams/${org}`
const ownTeams = (org: string) => `${settings}/user-teams/${org}`
const roster = (org: string, team: string) =>
  `${settings}/team-roster/${org}/${team}`
const people = (org: string) => `${settings}/people/${org}`
const candidates = (org: string, team: string) =>
  `${settings}/team-member-candidates/${org}/${team}`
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

async function signup(client: Caller, name: string, displayName = name) {
  const email = `${name}@example.test`
  const signed = await client.send("/api/auth/sign-up/email", {
    name: displayName,
    email,
    username: name,
    password: fixture.password
  })
  expect(signed.status).toBe(200)
  const { user } = (await signed.json()) as { user: { id: string } }
  return { id: user.id, email, name: displayName }
}

async function verify(
  client: Caller,
  email: string,
  readOtp: () => string | undefined
) {
  const sent = await client.send("/api/auth/email-otp/send-verification-otp", {
    email,
    type: "email-verification"
  })
  expect(sent.status).toBe(200)
  await sent.body?.cancel()
  const otp = readOtp()
  if (!otp) throw new Error("Missing synthetic verification code")
  const verified = await client.send("/api/auth/email-otp/verify-email", {
    email,
    otp
  })
  expect(verified.status).toBe(200)
  await verified.body?.cancel()
}

async function invite(
  manager: Caller,
  recipient: Caller,
  org: string,
  email: string
) {
  const invited = await manager.send(people(org), { email })
  expect(invited.status).toBe(200)
  const { invitation } = (await invited.json()) as {
    invitation: { id: string }
  }
  await expectPrivate(
    await recipient.send(`${settings}/user-invitations/accept`, {
      invitationId: invitation.id
    }),
    200,
    { action: "accept", invitationId: invitation.id }
  )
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

test.each([0, 1])(
  "enforces real provider seats at maximumMembersPerTeam=%s without exposing roster data",
  async (maximumMembersPerTeam) => {
    let otp: string | undefined
    const site = await startExample({
      ...optedIn,
      maximumMembersPerTeam,
      captureVerificationOtp: (code) => {
        otp = code
      }
    })
    try {
      const operator = caller(site.origin)
      const first = caller(site.origin)
      const second = caller(site.origin)
      const operatorUser = await signup(operator, "seatcapacityoperator")
      const firstUser = await signup(first, "seatcapacityfirst")
      const secondUser = await signup(second, "seatcapacitysecond")
      await verify(first, firstUser.email, () => otp)
      await verify(second, secondUser.email, () => otp)
      const opened = await createOrganization(operator, "seat-capacity-opened")
      await invite(operator, first, opened, firstUser.email)
      await invite(operator, second, opened, secondUser.email)
      const main = await seedTeam(site, operator, opened, "Design", [])
      const other = await seedTeam(site, operator, opened, "Research", [])
      const peopleBefore = await privateResponse(
        await operator.send(people(opened)),
        200
      )
      const selection = await sessionState(operator)
      const path = addMember(opened, main.id)
      const limit = { code: "TEAM_MEMBER_LIMIT_REACHED" }
      const initialCandidates = [operatorUser, firstUser, secondUser]
        .map(({ id, name }) => ({ userId: id, label: name }))
        .toSorted((a, b) => (a.userId < b.userId ? -1 : 1))
      const page = async (teamId: string, full: boolean, assigned?: string) => {
        await expectPrivate(
          await operator.send(candidates(opened, teamId)),
          200,
          {
            organizationId: opened,
            teamId,
            candidates: initialCandidates.filter(
              ({ userId }) => userId !== assigned
            ),
            nextCursor: null,
            teamMemberLimitReached: full
          }
        )
      }
      await page(main.id, maximumMembersPerTeam === 0)
      await expectPrivate(
        await first.send(candidates(opened, main.id)),
        403,
        forbidden
      )
      await expectPrivate(
        await operator.send(roster(opened, main.id)),
        404,
        notFound
      )
      await expectPrivate(
        await first.send(path, { userId: firstUser.id }),
        403,
        forbidden
      )
      const expectAdded = async (
        response: Response,
        scope: { organizationId: string; teamId: string; userId: string }
      ) => {
        const receipt = (await privateResponse(response, 200)) as {
          teamMemberId: string
        }
        expect(receipt).toStrictEqual({
          ...scope,
          teamMemberId: expect.any(String),
          action: "add"
        })
        return receipt
      }
      if (maximumMembersPerTeam === 0) {
        await expectPrivate(
          await operator.send(path, { userId: firstUser.id }),
          409,
          limit
        )
        await page(main.id, true)
        await page(other.id, true)
      } else {
        const scope = {
          organizationId: opened,
          teamId: main.id,
          userId: firstUser.id
        }
        const receipt = await expectAdded(
          await operator.send(path, { userId: firstUser.id }),
          scope
        )
        await expectPrivate(
          await operator.send(path, { userId: firstUser.id }),
          200,
          receipt
        )
        await expectPrivate(
          await operator.send(path, { userId: secondUser.id }),
          409,
          limit
        )
        await page(main.id, true, firstUser.id)
        await page(other.id, false)
        const neighbor = (await privateResponse(
          await operator.send(addMember(opened, other.id), {
            userId: secondUser.id
          }),
          200
        )) as { teamMemberId: string }
        const otherRoster = {
          organizationId: opened,
          teamId: other.id,
          members: [{ id: neighbor.teamMemberId, label: secondUser.name }]
        }
        await expectPrivate(
          await second.send(roster(opened, other.id)),
          200,
          otherRoster
        )
        await expectPrivate(
          await operator.send(roster(opened, main.id)),
          404,
          notFound
        )
        await expectPrivate(await first.send(roster(opened, main.id)), 200, {
          organizationId: opened,
          teamId: main.id,
          members: [{ id: receipt.teamMemberId, label: firstUser.name }]
        })
        await expectPrivate(
          await operator.send(
            `${settings}/team-member-remove/${opened}/${main.id}`,
            { userId: firstUser.id }
          ),
          200,
          { ...scope, teamMemberId: receipt.teamMemberId, action: "remove" }
        )
        await page(main.id, false)
        const replacement = (await privateResponse(
          await operator.send(path, { userId: secondUser.id }),
          200
        )) as { teamMemberId: string }
        await expectPrivate(await second.send(roster(opened, main.id)), 200, {
          organizationId: opened,
          teamId: main.id,
          members: [{ id: replacement.teamMemberId, label: secondUser.name }]
        })
        await expectPrivate(
          await second.send(roster(opened, other.id)),
          200,
          otherRoster
        )
      }
      await expectPrivate(await first.send(ownTeams(opened)), 200, {
        organizationId: opened,
        teams: []
      })
      await expectPrivate(
        await operator.send(people(opened)),
        200,
        peopleBefore
      )
      expect(await sessionState(operator)).toStrictEqual(selection)
    } finally {
      await site.close()
    }
  }
)

test.each([-1, 0.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
  "rejects invalid maximumMembersPerTeam=%s at startup",
  async (maximumMembersPerTeam) => {
    await expect(
      startExample({ ...optedIn, maximumMembersPerTeam }).then((site) =>
        site.close()
      )
    ).rejects.toThrow(
      "Maximum members per team must be a nonnegative safe integer."
    )
  }
)

test("rejects a configured team seat limit without the administrative fixture opt-in", async () => {
  await expect(
    startExample({ ...setup, maximumMembersPerTeam: 0 }).then((site) =>
      site.close()
    )
  ).rejects.toThrow(
    "Maximum members per team requires the disposable team administration fixture."
  )
})

test("keeps member addition off when only personal teams are enabled", async () => {
  const site = await startExample(setup)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamaddoff")
    const org = await createOrganization(owner, "team-add-off")
    const team = await seedTeam(site, owner, org, "Design", [])
    const response = await owner.send(addMember(org, team.id), {
      userId: user.id
    })
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: []
    })
  } finally {
    await site.close()
  }
})

test("rejects alternate identities, targets, and raw provider HTTP without an assignment", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamaddinvalid")
    const org = await createOrganization(owner, "team-add-invalid")
    const team = await seedTeam(site, owner, org, "Design", [])
    const path = addMember(org, team.id)
    const before = await privateResponse(await owner.send(catalogue(org)), 200)
    for (const input of [
      null,
      [],
      {},
      { userId: 4 },
      { userId: " " },
      { userId: user.email },
      { userId: user.id, organizationId: org },
      { userId: user.id, teamId: team.id },
      { userId: user.id, role: "admin" }
    ]) {
      await expectPrivate(await owner.send(path, input), 400, invalid)
    }
    await expectPrivate(
      await owner.send(
        path,
        { userId: user.id },
        { "Content-Type": "text/plain" }
      ),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?userId=another`, { userId: user.id }),
      400,
      invalid
    )
    await expectPrivate(await owner.send(path), 404, notFound)
    await expectPrivate(
      await owner.send(`${path}/extra`, { userId: user.id }),
      404,
      notFound
    )
    await expectPrivate(
      await owner.send(
        path,
        { userId: user.id },
        { Origin: "https://foreign.example.test" }
      ),
      403,
      forbidden
    )
    await expectPrivate(
      await caller(site.origin).send(path, { userId: user.id }),
      401,
      { code: "UNAUTHENTICATED" }
    )
    const raw = await owner.send("/api/auth/organization/add-team-member", {
      organizationId: org,
      teamId: team.id,
      userId: user.id
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectPrivate(await owner.send(catalogue(org)), 200, before)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: []
    })
  } finally {
    await site.close()
  }
})

test("adds only a current opened member to the scoped team under live permission and returns the same assignment on duplicate", async () => {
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
    const recipient = caller(site.origin)
    const ownerUser = await signup(owner, "teamaddowner")
    const actorUser = await signup(actor, "teamaddactor")
    const target = await signup(recipient, "teamaddtarget")
    await verify(actor, actorUser.email, () => otp)
    await verify(recipient, target.email, () => otp)
    const opened = await createOrganization(owner, "team-add-opened")
    await invite(owner, actor, opened, actorUser.email)
    const active = await createOrganization(actor, "team-add-active")
    await invite(actor, recipient, active, target.email)
    const team = await seedTeam(site, owner, opened, "Design", [
      ownerUser.id,
      actorUser.id
    ])
    const kept = await seedTeam(site, owner, opened, "Research", [ownerUser.id])
    const other = await seedTeam(site, actor, active, "Design", [
      actorUser.id,
      target.id
    ])
    const provider = site.organizationTeamFixture
    if (!provider) throw new Error("Missing in-process team fixture")
    await provider.setActiveTeam({
      headers: actor.sessionHeaders(),
      body: { teamId: other.id }
    })
    const actorBefore = await sessionState(actor)
    expect(actorBefore).toMatchObject({
      userId: actorUser.id,
      organizationId: active,
      teamId: other.id
    })
    const peopleBefore = await privateResponse(
      await owner.send(people(opened)),
      200
    )
    const { members } = peopleBefore as {
      members: { id: string; email: string }[]
    }
    const actorMembership = members.find(
      ({ email }) => email === actorUser.email
    )
    if (!actorMembership) throw new Error("Missing opened membership")
    const changeRole = async (role: "admin" | "member") => {
      await expectPrivate(
        await owner.send(
          `${people(opened)}/member-roles/${actorMembership.id}`,
          { roles: [role] }
        ),
        200,
        { organizationId: opened, memberId: actorMembership.id, roles: [role] }
      )
    }
    const body = { userId: target.id }
    const path = addMember(opened, team.id)
    await changeRole("admin")
    const otherRoster = await privateResponse(
      await actor.send(roster(active, other.id)),
      200
    )
    const initialRoster = await privateResponse(
      await actor.send(roster(opened, team.id)),
      200
    )
    await expectPrivate(await actor.send(path, body), 404, notFound)
    await expectPrivate(
      await actor.send(path, { userId: "missing-user" }),
      404,
      notFound
    )
    await invite(owner, recipient, opened, target.email)
    const targetBefore = await sessionState(recipient)
    const orgBefore = await privateResponse(
      await owner.send(people(opened)),
      200
    )
    const activeBefore = await privateResponse(
      await actor.send(people(active)),
      200
    )
    for (const mismatch of [
      addMember(opened, other.id),
      addMember(active, team.id),
      addMember(opened, "missing-team")
    ]) {
      await expectPrivate(await actor.send(mismatch, body), 404, notFound)
    }
    await expectPrivate(
      await owner.send(addMember(active, other.id), body),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(roster(opened, team.id)),
      200,
      initialRoster
    )
    await expectPrivate(
      await recipient.send(roster(opened, team.id)),
      404,
      notFound
    )
    await expectPrivate(await recipient.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: []
    })

    const added = await privateResponse(await actor.send(path, body), 200)
    const { teamMemberId } = added as { teamMemberId: string }
    expect(teamMemberId).toMatch(/^\S+$/u)
    const receipt = {
      organizationId: opened,
      teamId: team.id,
      userId: target.id,
      teamMemberId,
      action: "add"
    }
    expect(added).toStrictEqual(receipt)
    await expectPrivate(await actor.send(path, body), 200, receipt)
    const currentRoster = await privateResponse(
      await recipient.send(roster(opened, team.id)),
      200
    )
    const prior = initialRoster as { members: { id: string; label: string }[] }
    expect(currentRoster).toStrictEqual({
      organizationId: opened,
      teamId: team.id,
      members: expect.arrayContaining([
        ...prior.members,
        { id: teamMemberId, label: target.name }
      ])
    })
    expect(
      (currentRoster as { members: readonly unknown[] }).members
    ).toHaveLength(prior.members.length + 1)
    await expectPrivate(await recipient.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [team]
    })
    await expectPrivate(
      await actor.send(roster(active, other.id)),
      200,
      otherRoster
    )
    await expectPrivate(await owner.send(people(opened)), 200, orgBefore)
    await expectPrivate(await actor.send(people(active)), 200, activeBefore)
    expect(await sessionState(actor)).toStrictEqual(actorBefore)
    expect(await sessionState(recipient)).toStrictEqual(targetBefore)

    const keptRoster = await privateResponse(
      await owner.send(roster(opened, kept.id)),
      200
    )
    await changeRole("member")
    await expectPrivate(await actor.send(path, body), 403, forbidden)
    await expectPrivate(
      await actor.send(addMember(opened, kept.id), body),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(roster(opened, kept.id)),
      200,
      keptRoster
    )
    await expectPrivate(await recipient.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [team]
    })
    await expectPrivate(
      await recipient.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(await owner.send(path, body), 404, notFound)
    await expectPrivate(
      await actor.send(roster(opened, team.id)),
      200,
      initialRoster
    )
    await expectPrivate(await recipient.send(ownTeams(opened)), 404, notFound)
    await expectPrivate(
      await actor.send(roster(active, other.id)),
      200,
      otherRoster
    )
    expect((await sessionState(recipient)).userId).toBe(target.id)
  } finally {
    await site.close()
  }
})

test("keeps candidate reads off when only personal teams are enabled", async () => {
  const site = await startExample(setup)
  try {
    const owner = caller(site.origin)
    await signup(owner, "candidateoff")
    const org = await createOrganization(owner, "candidate-off")
    const team = await seedTeam(site, owner, org, "Design", [])
    const response = await owner.send(candidates(org, team.id))
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
  } finally {
    await site.close()
  }
})

test("pages only eligible opened-team candidates and reauthorizes independently of roster access", async () => {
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
    const first = caller(site.origin)
    const second = caller(site.origin)
    const outside = caller(site.origin)
    const ownerUser = await signup(owner, "candidateowner")
    const actorUser = await signup(actor, "candidateactor")
    const firstUser = await signup(first, "candidatefirst", "Same label")
    const secondUser = await signup(second, "candidatesecond", "Same label")
    const outsideUser = await signup(outside, "candidateoutside")
    const readOtp = () => otp
    for (const [client, user] of [
      [actor, actorUser],
      [first, firstUser],
      [second, secondUser],
      [outside, outsideUser]
    ] as const) {
      await verify(client, user.email, readOtp)
    }
    const opened = await createOrganization(owner, "candidate-opened")
    await invite(owner, actor, opened, actorUser.email)
    await invite(owner, first, opened, firstUser.email)
    await invite(owner, second, opened, secondUser.email)
    const active = await createOrganization(actor, "candidate-active")
    await invite(actor, outside, active, outsideUser.email)
    const target = await seedTeam(site, owner, opened, "Design", [ownerUser.id])
    const other = await seedTeam(site, actor, active, "Design", [actorUser.id])
    const path = candidates(opened, target.id)
    const before = await sessionState(actor)
    expect(before.organizationId).toBe(active)

    await expectPrivate(await actor.send(path), 403, forbidden)
    await expectPrivate(await outside.send(path), 404, notFound)
    await expectPrivate(await caller(site.origin).send(path), 401, {
      code: "UNAUTHENTICATED"
    })
    const org = await privateResponse(await owner.send(people(opened)), 200)
    const { members } = org as { members: { id: string; email: string }[] }
    const membership = members.find(({ email }) => email === actorUser.email)
    if (!membership) throw new Error("Missing the actor's opened membership")
    const changeRole = async (role: "admin" | "member") => {
      await expectPrivate(
        await owner.send(`${people(opened)}/member-roles/${membership.id}`, {
          roles: [role]
        }),
        200,
        {
          organizationId: opened,
          memberId: membership.id,
          roles: [role]
        }
      )
    }
    await changeRole("admin")
    await expectPrivate(
      await actor.send(roster(opened, target.id)),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(candidates(opened, other.id)),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(candidates(active, target.id)),
      404,
      notFound
    )
    await expectPrivate(
      await owner.send(candidates(active, other.id)),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(path, undefined, {
        Origin: "https://foreign.example.test"
      }),
      403,
      forbidden
    )
    await expectPrivate(await actor.send(path, {}), 404, notFound)

    const ordered = [actorUser, firstUser, secondUser]
      .map(({ id, name }) => ({ userId: id, label: name }))
      .toSorted((a, b) => (a.userId < b.userId ? -1 : 1))
    const firstRow = ordered[0]
    const lastRow = ordered.at(-1)
    if (!firstRow || !lastRow) throw new Error("Missing fixture candidates")
    const scope = { organizationId: opened, teamId: target.id }
    await expectPrivate(await actor.send(`${path}?limit=1`), 200, {
      ...scope,
      candidates: [firstRow],
      nextCursor: firstRow.userId
    })
    const continuation = `${path}?limit=2&after=${encodeURIComponent(firstRow.userId)}`
    await expectPrivate(await actor.send(continuation), 200, {
      ...scope,
      candidates: ordered.slice(1),
      nextCursor: null
    })
    await expectPrivate(
      await actor.send(`${path}?after=${encodeURIComponent(lastRow.userId)}`),
      200,
      { ...scope, candidates: [], nextCursor: null }
    )
    for (const query of ["", "?limit=25"]) {
      await expectPrivate(await actor.send(`${path}${query}`), 200, {
        ...scope,
        candidates: ordered,
        nextCursor: null
      })
    }
    for (const query of [
      "limit=0",
      "limit=26",
      "limit=01",
      "limit=1.5",
      "limit=1&limit=2",
      "after=",
      "after=a&after=b",
      "after=not%20an%20id",
      "organizationId=other"
    ]) {
      await expectPrivate(await actor.send(`${path}?${query}`), 400, invalid)
    }
    await expectPrivate(await actor.send(candidates(active, other.id)), 200, {
      organizationId: active,
      teamId: other.id,
      candidates: [{ userId: outsideUser.id, label: outsideUser.name }],
      nextCursor: null
    })
    await privateResponse(
      await actor.send(addMember(opened, target.id), { userId: firstUser.id }),
      200
    )
    await expectPrivate(await actor.send(path), 200, {
      ...scope,
      candidates: ordered.filter(({ userId }) => userId !== firstUser.id),
      nextCursor: null
    })
    await expectPrivate(
      await actor.send(roster(opened, target.id)),
      404,
      notFound
    )
    await changeRole("member")
    await expectPrivate(await actor.send(continuation), 403, forbidden)
    expect(await sessionState(actor)).toStrictEqual(before)
  } finally {
    await site.close()
  }
})

type AddDependencies = Parameters<
  typeof createFixtureOrganizationTeamMemberAdd
>[0]
const scope = { organizationId: "opened", teamId: "team", userId: "recipient" }
const receipt = { id: "assignment", teamId: scope.teamId, userId: scope.userId }
const uncertain = { code: "UNCONFIRMED" }
const outcomes = [
  {
    scenario: "a mismatched team in the receipt",
    make: () => Promise.resolve({ ...receipt, teamId: "other" }),
    confirmations: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a mismatched target in the receipt",
    make: () => Promise.resolve({ ...receipt, userId: "other" }),
    confirmations: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a receipt without an assignment ID",
    make: () => Promise.resolve({ teamId: scope.teamId, userId: scope.userId }),
    confirmations: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "an exact receipt not backed by persisted data",
    make: () => Promise.resolve(receipt),
    confirmations: 1,
    status: 503,
    body: uncertain
  },
  {
    scenario: "an unknown provider error",
    make: () => Promise.reject(new Error("Unknown outcome")),
    confirmations: 0,
    status: 503,
    body: uncertain
  },
  {
    scenario: "a provider team member limit denial",
    make: () =>
      Promise.reject(
        new APIError("FORBIDDEN", { code: "TEAM_MEMBER_LIMIT_REACHED" })
      ),
    confirmations: 0,
    status: 409,
    body: { code: "TEAM_MEMBER_LIMIT_REACHED" }
  }
]

test.each(outcomes)(
  "never retries or reports success for $scenario",
  async ({ make, confirmations, status, body }) => {
    const provider = vi.fn<AddDependencies["addTeamMember"]>(make)
    const confirmAssignment = vi.fn<AddDependencies["confirmAssignment"]>(
      () => false
    )
    const handler = createFixtureOrganizationTeamMemberAdd({
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      hasScopedTeam: () => true,
      addTeamMember: provider,
      confirmAssignment,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const result = await handler(
      new Request(
        `http://127.0.0.1${addMember(scope.organizationId, scope.teamId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: scope.userId })
        }
      ),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(result, status, body)
    expect(provider).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: scope
    })
    expect(confirmAssignment.mock.calls).toStrictEqual(
      confirmations ? [[scope, receipt.id]] : []
    )
  }
)
