import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationDynamicRoleDelete } from "../server/organization-dynamic-role-delete.ts"
import { createFixtureOrganizationDynamicRoleDeleteOptions } from "../server/organization-dynamic-role-delete-options.ts"

const settings = "/api/auth/organization-settings"
const catalogue = `${settings}/dynamic-roles`
const roles = (organizationId: string) => `${catalogue}/${organizationId}`
const deletePath = (organizationId: string, roleId: string) =>
  `${settings}/dynamic-role-delete/${organizationId}/${roleId}`
const fixtureOptions = {
  port: 0,
  database: "fixture",
  enableOrganizationSettings: true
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
      for (const line of response.headers.getSetCookie()) {
        const pair = line.split(";", 1)[0] ?? ""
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

async function signup(client: Caller, label: string) {
  const email = `${label}@example.test`
  const response = await client.send("/api/auth/sign-up/email", {
    email,
    username: label,
    name: label,
    password: fixture.password
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
  return email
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

async function snapshot(client: Caller, path: string): Promise<unknown> {
  const response = await client.send(path)
  expect(response.status).toBe(200)
  return response.json()
}

const optedIn = {
  ...fixtureOptions,
  enableOrganizationDynamicRoles: true
} as const
const notFound = { code: "NOT_FOUND" }
const forbidden = { code: "FORBIDDEN" }
const invalid = { code: "INVALID_INPUT" }
const sessionPath = "/api/auth/get-session?disableRefresh=true"

async function inviteMember(
  owner: Caller,
  member: Caller,
  org: string,
  email: string,
  readOtp: () => string | undefined
) {
  expect(
    (
      await member.send("/api/auth/email-otp/send-verification-otp", {
        email,
        type: "email-verification"
      })
    ).status
  ).toBe(200)
  const otp = readOtp()
  if (!otp) throw new Error("Missing synthetic OTP")
  expect(
    (await member.send("/api/auth/email-otp/verify-email", { email, otp }))
      .status
  ).toBe(200)
  const invited = await owner.send(`${settings}/people/${org}`, { email })
  expect(invited.status).toBe(200)
  const { invitation } = (await invited.json()) as {
    invitation: { id: string }
  }
  await expectPrivate(
    await member.send(`${settings}/user-invitations/accept`, {
      invitationId: invitation.id
    }),
    200,
    { invitationId: invitation.id, action: "accept" }
  )
}

const inUse = { code: "ROLE_IN_USE" }

const deleteOptions = (organizationId: string) =>
  `${settings}/dynamic-role-delete-options/${organizationId}`

test("keeps role deletion off by default", async () => {
  const site = await startExample(fixtureOptions)
  try {
    const owner = caller(site.origin)
    await signup(owner, "roledeleteoff")
    const org = await createOrganization(owner, "role-delete-off")
    const response = await owner.send(deletePath(org, "role"), {})
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
    await expectPrivate(await owner.send(deleteOptions(org)), 404, notFound)
  } finally {
    await site.close()
  }
})

test("authorizes before reference checks and deletes only an unreferenced exact role ID in the opened organization", async () => {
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
    const assignee = caller(site.origin)
    await signup(owner, "roledeleteowner")
    const email = await signup(actor, "roledeleteactor")
    const assigneeEmail = await signup(assignee, "roledeleteassignee")
    const opened = await createOrganization(owner, "role-delete-opened")
    await inviteMember(owner, actor, opened, email, () => otp)
    await inviteMember(owner, assignee, opened, assigneeEmail, () => otp)
    const active = await createOrganization(actor, "role-delete-active")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const seed = async (
      client: Caller,
      organizationId: string,
      role: string,
      permission: Record<string, string[]> = {}
    ) => {
      const result = await provider.createOrgRole({
        headers: client.sessionHeaders(),
        body: { organizationId, role, permission }
      })
      return result.roleData.id
    }
    const id = await seed(owner, opened, "reporting")
    const neighborId = await seed(owner, opened, "reporting-plus")
    const otherId = await seed(actor, active, "reporting")
    const deleteOnlyId = await seed(owner, opened, "delete-only", {
      ac: ["delete"]
    })
    const updateOnlyId = await seed(owner, opened, "update-only", {
      ac: ["update"]
    })
    const peoplePath = `${settings}/people/${opened}`
    const otherPeople = `${settings}/people/${active}`
    const { members } = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string }[]
    }
    const actorMembership = members.find((row) => row.email === email)
    const assigneeMembership = members.find(
      (row) => row.email === assigneeEmail
    )
    if (!actorMembership || !assigneeMembership)
      throw new Error("Missing synthetic memberships")
    const setRole = (memberId: string, role: string) =>
      provider.updateMemberRole({
        headers: owner.sessionHeaders(),
        body: { organizationId: opened, memberId, role }
      })
    await setRole(assigneeMembership.id, "member, reporting")
    const inviteRole = (
      client: Caller,
      organizationId: string,
      recipientEmail: string,
      role: string[]
    ) =>
      provider.seedInvitation({
        headers: client.sessionHeaders(),
        body: { organizationId, email: recipientEmail, role }
      })
    const path = deletePath(opened, id)
    const original = await snapshot(owner, roles(opened))
    const firstPeople = await snapshot(owner, peoplePath)
    await expectPrivate(await actor.send(path, {}), 403, forbidden)
    await expectPrivate(
      await actor.send(deletePath(opened, "missing"), {}),
      403,
      forbidden
    )
    await expectPrivate(await owner.send(path, {}), 409, inUse)
    await expectPrivate(await actor.send(deleteOptions(opened)), 403, forbidden)
    await setRole(actorMembership.id, "update-only")
    await expectPrivate(await actor.send(deleteOptions(opened)), 403, forbidden)
    await setRole(actorMembership.id, "member")
    const expectOptions = async (
      eligible: boolean,
      neighbor: boolean,
      deleteOnly = false
    ) => {
      await expectPrivate(await owner.send(deleteOptions(opened)), 200, {
        organizationId: opened,
        eligibleByRoleId: {
          [id]: eligible,
          [neighborId]: neighbor,
          [deleteOnlyId]: deleteOnly,
          [updateOnlyId]: true
        }
      })
    }
    await expectOptions(false, true, true)
    await expectPrivate(await owner.send(deleteOptions(active)), 404, notFound)
    await expectPrivate(
      await owner.send(`${deleteOptions(opened)}?organizationId=${active}`),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(deleteOptions(opened), undefined, {
        "Sec-Fetch-Site": "cross-site"
      }),
      403,
      forbidden
    )
    await expectPrivate(
      await caller(site.origin).send(deleteOptions(opened)),
      401,
      { code: "UNAUTHENTICATED" }
    )
    expect(await snapshot(owner, peoplePath)).toStrictEqual(firstPeople)
    expect(await snapshot(owner, roles(opened))).toStrictEqual(original)
    await inviteRole(owner, opened, "substring-role@example.test", [
      "member",
      "reporting-plus"
    ])
    await inviteRole(actor, active, "other-role@example.test", ["reporting"])
    await setRole(assigneeMembership.id, "member, reporting-plus")
    await setRole(actorMembership.id, "delete-only")
    await expectPrivate(await actor.send(deleteOptions(opened)), 403, forbidden)
    await expectPrivate(await actor.send(deleteOptions(active)), 200, {
      organizationId: active,
      eligibleByRoleId: { [otherId]: false }
    })
    // Prefix-only references and a same-name role in a different organization do not block this ID.
    await expectOptions(true, false)
    const pending = await inviteRole(owner, opened, "exact-role@example.test", [
      "member",
      "reporting"
    ])
    const withPending = await snapshot(owner, peoplePath)
    const selection = await snapshot(actor, sessionPath)
    const ownerSelection = await snapshot(owner, sessionPath)
    const otherBefore = await snapshot(actor, roles(active))
    const otherPeopleBefore = await snapshot(actor, otherPeople)
    expect(selection).toMatchObject({
      session: { activeOrganizationId: active }
    })
    await expectPrivate(await actor.send(roles(opened)), 403, forbidden)
    for (const wrong of [
      deletePath(opened, otherId),
      deletePath(active, id),
      deletePath(opened, "missing")
    ]) {
      await expectPrivate(await actor.send(wrong, {}), 404, notFound)
    }
    await expectPrivate(
      await owner.send(deletePath(active, otherId), {}),
      404,
      notFound
    )
    await expectPrivate(await actor.send(path, {}), 409, inUse)
    await expectOptions(false, false)
    const expired = new Date(pending.expiresAt).getTime()
    expect(expired).toBeGreaterThan(Date.now())
    vi.setSystemTime(expired + 1000)
    try {
      await expectPrivate(await actor.send(path, {}), 409, inUse)
      await expectOptions(false, false)
    } finally {
      vi.useRealTimers()
    }
    expect(await snapshot(owner, peoplePath)).toStrictEqual(withPending)
    expect(await snapshot(owner, roles(opened))).toStrictEqual(original)
    await expectPrivate(
      await owner.send(`${peoplePath}/cancel-invitation`, {
        invitationId: pending.id
      }),
      200,
      { organizationId: opened, invitationId: pending.id, action: "cancel" }
    )
    await expectOptions(true, false)
    const peopleBeforeDelete = await snapshot(owner, peoplePath)
    await expectPrivate(await actor.send(path, {}), 200, {
      organizationId: opened,
      roleId: id,
      action: "delete"
    })
    await expectPrivate(await actor.send(path, {}), 404, notFound)
    await expectPrivate(await actor.send(roles(opened)), 403, forbidden)
    await expectPrivate(await owner.send(roles(opened)), 200, {
      organizationId: opened,
      roles: [
        { id: neighborId, role: "reporting-plus", permissionCount: 0 },
        { id: deleteOnlyId, role: "delete-only", permissionCount: 1 },
        { id: updateOnlyId, role: "update-only", permissionCount: 1 }
      ]
    })
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBeforeDelete)
    expect(await snapshot(actor, otherPeople)).toStrictEqual(otherPeopleBefore)
    expect(await snapshot(actor, roles(active))).toStrictEqual(otherBefore)
    expect(await snapshot(actor, sessionPath)).toStrictEqual(selection)
    expect(await snapshot(owner, sessionPath)).toStrictEqual(ownerSelection)

    await setRole(actorMembership.id, "member")
    await expectPrivate(
      await actor.send(deletePath(opened, deleteOnlyId), {}),
      403,
      forbidden
    )
  } finally {
    await site.close()
  }
})

const optionsOrg = "opened"
const listedOptionsRoles = [
  { organizationId: optionsOrg, id: "reporting-id", role: "reporting" },
  { organizationId: optionsOrg, id: "neighbor-id", role: "reporting-plus" },
  { organizationId: optionsOrg, id: "reserved-id", role: "OWNER" }
]
const optionsCases = [
  {
    scenario: "authorized scoped roles",
    result: listedOptionsRoles,
    scans: 1,
    status: 200,
    body: {
      organizationId: optionsOrg,
      eligibleByRoleId: {
        "reporting-id": true,
        "neighbor-id": false,
        "reserved-id": false
      }
    }
  },
  {
    scenario: "cross-organization provider rows",
    result: [{ ...listedOptionsRoles[0], organizationId: "other" }],
    scans: 0,
    status: 503,
    body: { code: "UNAVAILABLE" }
  },
  {
    scenario: "revoked delete authorization after the list read",
    result: listedOptionsRoles,
    revoked: true,
    scans: 0,
    status: 403,
    body: forbidden
  },
  {
    scenario: "a failed reference scan",
    result: listedOptionsRoles,
    scanFailed: true,
    scans: 1,
    status: 503,
    body: { code: "UNAVAILABLE" }
  }
]
type OptionsDependencies = Parameters<
  typeof createFixtureOrganizationDynamicRoleDeleteOptions
>[0]

test.each(optionsCases)(
  "filters eligibility without per-role scans: $scenario",
  async ({ result, scans, status, body, revoked, scanFailed }) => {
    let mayDelete = true
    const listOrgRoles = vi.fn<OptionsDependencies["listOrgRoles"]>(() => {
      if (revoked) mayDelete = false
      return Promise.resolve(result)
    })
    const readReferencedRoles = vi.fn<
      OptionsDependencies["readReferencedRoles"]
    >(() => {
      if (scanFailed) throw new Error("reference scan failed")
      return new Set(["reporting-plus"])
    })
    const handle = createFixtureOrganizationDynamicRoleDeleteOptions({
      readSession: () =>
        Promise.resolve({
          user: { id: "actor" },
          session: { userId: "actor" }
        }),
      hasPermission: ({ body: { permissions } }) =>
        Promise.resolve({
          success: mayDelete || permissions["ac"]?.includes("read") === true
        }),
      listOrgRoles,
      readReferencedRoles,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const response = await handle(
      new Request(`http://127.0.0.1${deleteOptions(optionsOrg)}`),
      {
        exact: true,
        sameSite: true,
        sessionHeaders
      }
    )
    await expectPrivate(response, status, body)
    expect(listOrgRoles).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      query: { organizationId: optionsOrg }
    })
    expect(readReferencedRoles.mock.calls).toStrictEqual(
      scans ? [[optionsOrg]] : []
    )
  }
)

test("rejects malformed deletion requests, alternate identities and predefined names without writing", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    await signup(owner, "roledeleteinvalid")
    const opened = await createOrganization(owner, "role-delete-invalid")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const {
      roleData: { id }
    } = await provider.createOrgRole({
      headers: owner.sessionHeaders(),
      body: { organizationId: opened, role: "reporting", permission: {} }
    })
    const path = deletePath(opened, id)
    const before = await snapshot(owner, roles(opened))
    for (const body of [
      null,
      [],
      { organizationId: opened },
      { roleId: id },
      { roleName: "reporting" },
      { confirm: true }
    ]) {
      await expectPrivate(await owner.send(path, body), 400, invalid)
    }
    await expectPrivate(
      await owner.send(path, {}, { "Content-Type": "text/plain" }),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(path, {}, { Origin: "https://foreign.example.test" }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(`${path}?roleName=reporting`, {}),
      400,
      invalid
    )
    await expectPrivate(await owner.send(path), 404, notFound)
    await expectPrivate(await owner.send(`${path}/extra`, {}), 404, notFound)
    await expectPrivate(
      await owner.send(deletePath(opened, "owner"), {}),
      404,
      notFound
    )
    await expectPrivate(await caller(site.origin).send(path, {}), 401, {
      code: "UNAUTHENTICATED"
    })
    expect(await snapshot(owner, roles(opened))).toStrictEqual(before)
  } finally {
    await site.close()
  }
})

type Dependencies = Parameters<
  typeof createFixtureOrganizationDynamicRoleDelete
>[0]
const scope = { organizationId: "opened", roleId: "reporting-id" }
const readSession = () =>
  Promise.resolve({ user: { id: "actor" }, session: { userId: "actor" } })
const requestForRole = () =>
  new Request(
    `http://127.0.0.1${deletePath(scope.organizationId, scope.roleId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }
  )

const faults = [
  {
    scenario: "an explicit false success flag",
    result: { success: false },
    confirms: 0
  },
  {
    scenario: "an unexpected provider success shape",
    result: { success: true, roleId: "other" },
    confirms: 0
  },
  {
    scenario: "a persisted ID that still exists",
    result: { success: true },
    confirms: 1
  },
  {
    scenario: "an absence read that failed",
    result: { success: true },
    confirms: 1,
    throws: true
  },
  {
    scenario: "a lost provider acknowledgement",
    result: new Error("receipt lost"),
    confirms: 0
  }
]

test.each(faults)(
  "does not replay deletion or claim success after $scenario",
  async ({ result, confirms, throws }) => {
    const deleteOrgRole = vi.fn<Dependencies["deleteOrgRole"]>(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result)
    )
    const isRoleAbsent = vi.fn<Dependencies["isRoleAbsent"]>(() => {
      if (throws) throw new Error("read failed")
      return false
    })
    const handle = createFixtureOrganizationDynamicRoleDelete({
      readSession,
      hasPermission: () => Promise.resolve({ success: true }),
      readRoleName: () => "reporting",
      hasRoleReferences: () => false,
      deleteOrgRole,
      isRoleAbsent,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    await expectPrivate(
      await handle(requestForRole(), {
        exact: true,
        sameSite: true,
        sessionHeaders
      }),
      503,
      { code: "UNCONFIRMED" }
    )
    expect(deleteOrgRole).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: scope
    })
    expect(isRoleAbsent.mock.calls).toStrictEqual(
      confirms ? [[scope.roleId]] : []
    )
  }
)

test.each([
  {
    situation: "missing ac:delete",
    authorized: false,
    status: 403,
    expected: forbidden
  },
  {
    situation: "a predefined role",
    authorized: true,
    status: 404,
    expected: notFound
  }
])(
  "does not inspect references or call the provider for $situation",
  async ({ authorized, status, expected }) => {
    const hasPermission = vi.fn<Dependencies["hasPermission"]>(() =>
      Promise.resolve({ success: authorized })
    )
    const readRoleName = vi.fn<Dependencies["readRoleName"]>(() => "owner")
    const hasRoleReferences = vi.fn<Dependencies["hasRoleReferences"]>()
    const deleteOrgRole = vi.fn<Dependencies["deleteOrgRole"]>()
    const isRoleAbsent = vi.fn<Dependencies["isRoleAbsent"]>()
    const handle = createFixtureOrganizationDynamicRoleDelete({
      readSession,
      hasPermission,
      readRoleName,
      hasRoleReferences,
      deleteOrgRole,
      isRoleAbsent,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    await expectPrivate(
      await handle(requestForRole(), {
        exact: true,
        sameSite: true,
        sessionHeaders
      }),
      status,
      expected
    )
    expect(hasPermission).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: {
        organizationId: scope.organizationId,
        permissions: { ac: ["delete"] }
      }
    })
    expect(readRoleName).toHaveBeenCalledTimes(authorized ? 1 : 0)
    expect(hasRoleReferences).not.toHaveBeenCalled()
    expect(deleteOrgRole).not.toHaveBeenCalled()
    expect(isRoleAbsent).not.toHaveBeenCalled()
  }
)
