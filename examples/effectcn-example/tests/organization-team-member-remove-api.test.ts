import { APIError } from "better-auth/api"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationTeamMemberRemove } from "../server/organization-team-member-remove.ts"

const settings = "/api/auth/organization-settings"
const removeMember = (org: string, team: string) =>
  `${settings}/team-member-remove/${org}/${team}`
const ownTeams = (org: string) => `${settings}/user-teams/${org}`
const roster = (org: string, team: string) =>
  `${settings}/team-roster/${org}/${team}`
const people = (org: string) => `${settings}/people/${org}`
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

async function signup(client: Caller, name: string) {
  const email = `${name}@example.test`
  const signed = await client.send("/api/auth/sign-up/email", {
    name,
    email,
    username: name,
    password: fixture.password
  })
  expect(signed.status).toBe(200)
  const { user } = (await signed.json()) as { user: { id: string } }
  return { id: user.id, email, name }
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

test("keeps removal off when only personal teams are enabled", async () => {
  const site = await startExample(setup)
  try {
    const owner = caller(site.origin)
    const user = await signup(owner, "teamremoveoff")
    const org = await createOrganization(owner, "team-remove-off")
    const team = await seedTeam(site, owner, org, "Design", [user.id])
    const response = await owner.send(removeMember(org, team.id), {
      userId: user.id
    })
    expect(await privateResponse(response, 404)).toStrictEqual(notFound)
    await expectPrivate(await owner.send(ownTeams(org)), 200, {
      organizationId: org,
      teams: [team]
    })
  } finally {
    await site.close()
  }
})

test("removes exactly the opened assignment using current member:delete, without changing membership, account or selection", async () => {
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
    const target = await signup(owner, "teamremovetarget")
    const actorUser = await signup(actor, "teamremoveactor")
    await verify(owner, target.email, () => otp)
    await verify(actor, actorUser.email, () => otp)
    const opened = await createOrganization(owner, "team-remove-opened")
    await invite(owner, actor, opened, actorUser.email)
    const active = await createOrganization(actor, "team-remove-active")
    await invite(actor, owner, active, target.email)
    const main = await seedTeam(site, owner, opened, "Design", [target.id])
    const kept = await seedTeam(site, owner, opened, "Research", [target.id])
    const other = await seedTeam(site, actor, active, "Design", [
      target.id,
      actorUser.id
    ])
    const switched = await owner.send(settings, {
      action: "switch",
      organizationId: opened
    })
    expect(switched.status).toBe(200)
    await switched.body?.cancel()
    expect((await sessionState(owner)).organizationId).toBe(opened)
    const provider = site.organizationTeamFixture
    if (!provider) throw new Error("Missing in-process team fixture")
    await provider.setActiveTeam({
      headers: owner.sessionHeaders(),
      body: { teamId: main.id }
    })
    await provider.setActiveTeam({
      headers: actor.sessionHeaders(),
      body: { teamId: other.id }
    })
    const actorBefore = await sessionState(actor)
    const targetBefore = await sessionState(owner)
    expect(actorBefore).toMatchObject({
      organizationId: active,
      teamId: other.id
    })
    expect(targetBefore).toMatchObject({
      organizationId: opened,
      teamId: main.id
    })

    const path = removeMember(opened, main.id)
    const body = { userId: target.id }
    const mainBefore = await privateResponse(
      await owner.send(roster(opened, main.id)),
      200
    )
    const keptBefore = await privateResponse(
      await owner.send(roster(opened, kept.id)),
      200
    )
    const otherBefore = await privateResponse(
      await actor.send(roster(active, other.id)),
      200
    )
    const { members: assignments } = mainBefore as {
      members: { id: string; label: string }[]
    }
    const assignment = assignments.find(({ label }) => label === target.name)
    const org = await privateResponse(await owner.send(people(opened)), 200)
    const { members } = org as { members: { id: string; email: string }[] }
    const actorMembership = members.find(
      ({ email }) => email === actorUser.email
    )
    const targetMembership = members.find(({ email }) => email === target.email)
    if (!actorMembership || !targetMembership || !assignment) {
      throw new Error("Missing fixture identities")
    }
    expect(new Set([assignment.id, target.id, targetMembership.id]).size).toBe(
      3
    )
    const changeRole = async (role: "admin" | "member") => {
      await expectPrivate(
        await owner.send(
          `${people(opened)}/member-roles/${actorMembership.id}`,
          {
            roles: [role]
          }
        ),
        200,
        { organizationId: opened, memberId: actorMembership.id, roles: [role] }
      )
    }

    await changeRole("admin")
    await changeRole("member")
    await expectPrivate(await actor.send(path, body), 403, forbidden)
    await expectPrivate(
      await actor.send(path, { userId: "unknown-user" }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(roster(opened, main.id)),
      200,
      mainBefore
    )
    await changeRole("admin")
    const peopleBefore = await privateResponse(
      await owner.send(people(opened)),
      200
    )
    const otherPeopleBefore = await privateResponse(
      await actor.send(people(active)),
      200
    )
    await expectPrivate(
      await actor.send(roster(opened, main.id)),
      404,
      notFound
    )
    for (const mismatch of [
      removeMember(opened, other.id),
      removeMember(active, main.id),
      removeMember(opened, "missing-team")
    ]) {
      await expectPrivate(await actor.send(mismatch, body), 404, notFound)
    }
    for (const userId of [
      actorUser.id,
      assignment.id,
      targetMembership.id,
      "unknown-user"
    ]) {
      await expectPrivate(await actor.send(path, { userId }), 404, notFound)
    }
    for (const invalidBody of [
      null,
      [],
      {},
      { userId: 3 },
      { userId: target.email },
      { ...body, teamMemberId: assignment.id },
      { ...body, teamId: kept.id }
    ]) {
      await expectPrivate(await actor.send(path, invalidBody), 400, invalid)
    }
    await expectPrivate(
      await actor.send(`${path}?teamId=${kept.id}`, body),
      400,
      invalid
    )
    await expectPrivate(
      await actor.send(path, body, { "Content-Type": "text/plain" }),
      400,
      invalid
    )
    await expectPrivate(
      await actor.send(path, body, { Origin: "https://foreign.example.test" }),
      403,
      forbidden
    )
    await expectPrivate(await actor.send(path), 404, notFound)
    await expectPrivate(await actor.send(`${path}/extra`, body), 404, notFound)
    await expectPrivate(await caller(site.origin).send(path, body), 401, {
      code: "UNAUTHENTICATED"
    })
    const raw = await actor.send("/api/auth/organization/remove-team-member", {
      ...body,
      organizationId: opened,
      teamId: main.id
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectPrivate(
      await owner.send(roster(opened, main.id)),
      200,
      mainBefore
    )
    await expectPrivate(
      await owner.send(roster(opened, kept.id)),
      200,
      keptBefore
    )
    await expectPrivate(
      await actor.send(roster(active, other.id)),
      200,
      otherBefore
    )
    await expectPrivate(await owner.send(people(opened)), 200, peopleBefore)
    await expectPrivate(
      await actor.send(people(active)),
      200,
      otherPeopleBefore
    )
    expect(await sessionState(owner)).toStrictEqual(targetBefore)
    expect(await sessionState(actor)).toStrictEqual(actorBefore)

    await expectPrivate(await actor.send(path, body), 200, {
      organizationId: opened,
      teamId: main.id,
      userId: target.id,
      teamMemberId: assignment.id,
      action: "remove"
    })
    await expectPrivate(await actor.send(path, body), 404, notFound)
    await expectPrivate(
      await owner.send(roster(opened, main.id)),
      404,
      notFound
    )
    await expectPrivate(
      await actor.send(roster(opened, main.id)),
      404,
      notFound
    )
    await expectPrivate(await owner.send(ownTeams(opened)), 200, {
      organizationId: opened,
      teams: [kept]
    })
    await expectPrivate(
      await owner.send(roster(opened, kept.id)),
      200,
      keptBefore
    )
    await expectPrivate(
      await actor.send(roster(active, other.id)),
      200,
      otherBefore
    )
    await expectPrivate(await owner.send(people(opened)), 200, peopleBefore)
    await expectPrivate(
      await actor.send(people(active)),
      200,
      otherPeopleBefore
    )
    expect(await sessionState(owner)).toStrictEqual(targetBefore)
    expect(await sessionState(actor)).toStrictEqual(actorBefore)
  } finally {
    await site.close()
  }
})

test("binds roster-row removal to the exact current assignment and both current grants", async () => {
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
    const target = await signup(owner, "rosterremovetarget")
    const operator = await signup(actor, "rosterremoveactor")
    await verify(owner, target.email, () => otp)
    await verify(actor, operator.email, () => otp)
    const opened = await createOrganization(owner, "roster-remove-opened")
    await invite(owner, actor, opened, operator.email)
    const active = await createOrganization(actor, "roster-remove-active")
    await invite(actor, owner, active, target.email)
    const main = await seedTeam(site, owner, opened, "Design", [
      target.id,
      operator.id
    ])
    const kept = await seedTeam(site, owner, opened, "Research", [target.id])
    const other = await seedTeam(site, actor, active, "Design", [
      target.id,
      operator.id
    ])
    const path = removeMember(opened, main.id)
    const mainRoster = roster(opened, main.id)
    const keptRoster = roster(opened, kept.id)
    const otherRoster = roster(active, other.id)
    const mainBefore = await privateResponse(await actor.send(mainRoster), 200)
    const keptBefore = await privateResponse(await owner.send(keptRoster), 200)
    const otherBefore = await privateResponse(
      await actor.send(otherRoster),
      200
    )
    type Roster = { members: { id: string; label: string }[] }
    const findRow = (snapshot: unknown, label: string) => {
      const row = (snapshot as Roster).members.find(
        (member) => member.label === label
      )
      if (!row) throw new Error(`Missing fixture roster row: ${label}`)
      expect(Object.keys(row).sort()).toStrictEqual(["id", "label"])
      return row
    }
    const original = findRow(mainBefore, target.name)
    const keptRow = findRow(keptBefore, target.name)
    const otherRow = findRow(otherBefore, target.name)
    const body = { teamMemberId: original.id }
    const initialPeople = await privateResponse(
      await owner.send(people(opened)),
      200
    )
    const operatorMembership = (
      initialPeople as { members: { id: string; email: string }[] }
    ).members.find(({ email }) => email === operator.email)
    if (!operatorMembership)
      throw new Error("Missing the operator's opened membership")
    const changeRole = async (role: "admin" | "member") => {
      await expectPrivate(
        await owner.send(
          `${people(opened)}/member-roles/${operatorMembership.id}`,
          { roles: [role] }
        ),
        200,
        {
          organizationId: opened,
          memberId: operatorMembership.id,
          roles: [role]
        }
      )
    }
    const add = async (userId: string) => {
      const response = await privateResponse(
        await owner.send(`${settings}/team-member-add/${opened}/${main.id}`, {
          userId
        }),
        200
      )
      return (response as { teamMemberId: string }).teamMemberId
    }

    await changeRole("admin")
    await changeRole("member")
    await expectPrivate(await actor.send(path, body), 403, forbidden)
    await expectPrivate(
      await actor.send(path, { teamMemberId: "missing-assignment" }),
      403,
      forbidden
    )
    await expectPrivate(await actor.send(mainRoster), 200, mainBefore)
    await changeRole("admin")
    const operatorRow = findRow(mainBefore, operator.name)
    await expectPrivate(await owner.send(path, { userId: operator.id }), 200, {
      organizationId: opened,
      teamId: main.id,
      userId: operator.id,
      teamMemberId: operatorRow.id,
      action: "remove"
    })
    await expectPrivate(await actor.send(mainRoster), 404, notFound)
    await expectPrivate(await actor.send(path, body), 404, notFound)
    await expectPrivate(await owner.send(mainRoster), 200, {
      organizationId: opened,
      teamId: main.id,
      members: [original]
    })
    const currentOperatorRow = {
      id: await add(operator.id),
      label: operator.name
    }
    const currentRoster = await privateResponse(
      await actor.send(mainRoster),
      200
    )
    const openedPeople = await privateResponse(
      await owner.send(people(opened)),
      200
    )
    const otherPeople = await privateResponse(
      await actor.send(people(active)),
      200
    )
    const actorBefore = await sessionState(actor)
    const targetBefore = await sessionState(owner)
    expect(actorBefore.organizationId).toBe(active)
    for (const teamMemberId of [
      "missing-assignment",
      target.id,
      keptRow.id,
      otherRow.id
    ]) {
      await expectPrivate(
        await actor.send(path, { teamMemberId }),
        404,
        notFound
      )
    }
    await expectPrivate(
      await actor.send(removeMember(active, main.id), body),
      404,
      notFound
    )
    for (const invalidBody of [
      { ...body, userId: target.id },
      { ...body, userId: operator.id },
      { ...body, teamId: main.id },
      { teamMemberId: "" },
      { teamMemberId: 42 }
    ]) {
      await expectPrivate(await actor.send(path, invalidBody), 400, invalid)
    }
    await expectPrivate(await actor.send(mainRoster), 200, currentRoster)
    await expectPrivate(await actor.send(path, body), 200, {
      organizationId: opened,
      teamId: main.id,
      userId: target.id,
      teamMemberId: original.id,
      action: "remove"
    })
    await expectPrivate(await actor.send(mainRoster), 200, {
      organizationId: opened,
      teamId: main.id,
      members: [currentOperatorRow]
    })
    await expectPrivate(await owner.send(mainRoster), 404, notFound)
    await expectPrivate(await actor.send(path, body), 404, notFound)
    const replacement = await add(target.id)
    expect(replacement).not.toBe(original.id)
    const restored = await privateResponse(await actor.send(mainRoster), 200)
    expect((restored as Roster).members).toHaveLength(2)
    expect(findRow(restored, target.name)).toStrictEqual({
      id: replacement,
      label: target.name
    })
    expect(findRow(restored, operator.name)).toStrictEqual(currentOperatorRow)
    await expectPrivate(await actor.send(path, body), 404, notFound)
    await expectPrivate(await actor.send(mainRoster), 200, restored)
    await expectPrivate(await owner.send(keptRoster), 200, keptBefore)
    await expectPrivate(await actor.send(otherRoster), 200, otherBefore)
    await expectPrivate(await owner.send(people(opened)), 200, openedPeople)
    await expectPrivate(await actor.send(people(active)), 200, otherPeople)
    expect(await sessionState(actor)).toStrictEqual(actorBefore)
    expect(await sessionState(owner)).toStrictEqual(targetBefore)
  } finally {
    await site.close()
  }
})

const targetScope = {
  organizationId: "opened",
  teamId: "team",
  userId: "recipient"
}
const providerReceipt = { message: "Team member removed successfully." }
const outcomes = [
  {
    scenario: "malformed receipt after deletion",
    result: { message: "unexpected" },
    deleted: true,
    confirmations: 0
  },
  {
    scenario: "receipt with unexpected scope",
    result: { ...providerReceipt, teamId: "other" },
    deleted: true,
    confirmations: 0
  },
  {
    scenario: "receipt without persisted deletion",
    result: providerReceipt,
    deleted: false,
    confirmations: 1
  },
  {
    scenario: "receipt with failed absence read",
    result: providerReceipt,
    deleted: true,
    confirmError: true,
    confirmations: 1
  },
  {
    scenario: "provider failure after deletion",
    result: new Error("receipt lost"),
    deleted: true,
    confirmations: 0
  },
  {
    scenario: "provider denies after permission preflight",
    result: new APIError("FORBIDDEN", {
      code: "YOU_ARE_NOT_ALLOWED_TO_REMOVE_A_TEAM_MEMBER"
    }),
    deleted: false,
    confirmations: 0,
    denied: true
  }
]

type RemoveDependencies = Parameters<
  typeof createFixtureOrganizationTeamMemberRemove
>[0]

test.each(
  outcomes.flatMap(
    (outcome) =>
      [
        { outcome, identity: "userId" },
        { outcome, identity: "teamMemberId" }
      ] as const
  )
)(
  "$identity does not retry or claim success after $outcome.scenario",
  async ({ outcome, identity }) => {
    const { result, deleted, confirmError, confirmations, denied } = outcome
    let assignmentExists = true
    const removeTeamMember = vi.fn<RemoveDependencies["removeTeamMember"]>(
      () => {
        assignmentExists = !deleted
        if (result instanceof Error) return Promise.reject(result)
        return Promise.resolve(result)
      }
    )
    const confirmAbsence = vi.fn<RemoveDependencies["confirmAbsence"]>(() => {
      if (confirmError) throw new Error("read failed")
      return !assignmentExists
    })
    const hasPermission = vi.fn<RemoveDependencies["hasPermission"]>(() =>
      Promise.resolve({ success: true })
    )
    const readAssignment = vi.fn<RemoveDependencies["readAssignment"]>(
      () => "assignment"
    )
    const readOwnTeams = vi.fn<RemoveDependencies["readOwnTeams"]>(() => [
      { id: targetScope.teamId, name: "Design" }
    ])
    const readAssignmentUser = vi.fn<RemoveDependencies["readAssignmentUser"]>(
      () => targetScope.userId
    )
    const handle = createFixtureOrganizationTeamMemberRemove({
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      hasScopedTeam: () => true,
      hasPermission,
      readOwnTeams,
      readAssignment,
      readAssignmentUser,
      removeTeamMember,
      confirmAbsence,
      serialize: createInvitationDecisionQueue()
    })
    const { organizationId, teamId, userId } = targetScope
    const sessionHeaders = new Headers()
    const response = await handle(
      new Request(`http://127.0.0.1${removeMember(organizationId, teamId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          identity === "userId" ? { userId } : { teamMemberId: "assignment" }
        )
      }),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(
      response,
      denied ? 403 : 503,
      denied ? forbidden : { code: "UNCONFIRMED" }
    )
    expect(hasPermission).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: { organizationId, permissions: { member: ["delete"] } }
    })
    const byAssignment = identity === "teamMemberId"
    expect(readOwnTeams.mock.calls).toStrictEqual(
      byAssignment ? [[organizationId, "actor"]] : []
    )
    expect(readAssignmentUser.mock.calls).toStrictEqual(
      byAssignment ? [[{ organizationId, teamId }, "assignment"]] : []
    )
    expect(readAssignment).toHaveBeenCalledExactlyOnceWith(targetScope)
    expect(removeTeamMember).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: targetScope
    })
    expect(confirmAbsence.mock.calls).toStrictEqual(
      confirmations ? [[targetScope, "assignment"]] : []
    )
    expect(assignmentExists).toBe(!deleted)
  }
)
