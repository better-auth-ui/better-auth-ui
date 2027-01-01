import { defaultStatements } from "better-auth/plugins/organization/access"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationDynamicRoleEdit } from "../server/organization-dynamic-role-edit.ts"

const settings = "/api/auth/organization-settings"
const catalogue = `${settings}/dynamic-roles`
const roles = (organizationId: string) => `${catalogue}/${organizationId}`
const editPath = (organizationId: string, roleId: string) =>
  `${settings}/dynamic-role-edit/${organizationId}/${roleId}`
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

test("offers only live delegable grants to an updater who cannot create roles", async () => {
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
    await signup(owner, "roleoptionsowner")
    const email = await signup(actor, "roleoptionsactor")
    const opened = await createOrganization(owner, "role-options-opened")
    await inviteMember(owner, actor, opened, email, () => otp)
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const headers = owner.sessionHeaders()
    const seed = (role: string, permission: Record<string, string[]>) =>
      provider.createOrgRole({
        headers,
        body: { organizationId: opened, role, permission }
      })
    const saved = { invitation: ["cancel"], team: ["delete"] }
    const {
      roleData: { id }
    } = await seed("reporting", saved)
    const readAndUpdate = { ac: ["read", "update"] }
    const delegable = { ...readAndUpdate, invitation: ["create"] }
    await seed("editor", delegable)
    await seed("limited-editor", readAndUpdate)
    const peoplePath = `${settings}/people/${opened}`
    const { members } = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string }[]
    }
    const membership = members.find((row) => row.email === email)
    if (!membership) throw new Error("Missing synthetic membership")
    const setRole = (role: string) =>
      provider.updateMemberRole({
        headers,
        body: { organizationId: opened, memberId: membership.id, role }
      })
    const path = editPath(opened, id)
    const detail = {
      organizationId: opened,
      role: { id, role: "reporting", permission: saved }
    }
    await setRole("editor")
    const createOptions = await actor.send(
      `${settings}/dynamic-role-create/${opened}`
    )
    expect(createOptions.status).toBe(403)
    await expectPrivate(createOptions, 403, forbidden)
    await expectPrivate(await actor.send(path), 200, {
      ...detail,
      canUpdate: true,
      editablePermissions: delegable
    })
    await setRole("limited-editor")
    await expectPrivate(await actor.send(path), 200, {
      ...detail,
      canUpdate: true,
      editablePermissions: readAndUpdate
    })
    await expectPrivate(
      await actor.send(path, { permission: { invitation: ["create"] } }),
      403,
      forbidden
    )
    await setRole("member")
    await expectPrivate(await actor.send(path), 200, {
      ...detail,
      canUpdate: false
    })
    await expectPrivate(
      await actor.send(path, { permission: {} }),
      403,
      forbidden
    )
    await expectPrivate(await owner.send(path), 200, {
      ...detail,
      canUpdate: true,
      editablePermissions: defaultStatements
    })
  } finally {
    await site.close()
  }
})

test("keeps role detail and updates off by default", async () => {
  const site = await startExample(fixtureOptions)
  try {
    const owner = caller(site.origin)
    await signup(owner, "roleeditoff")
    const org = await createOrganization(owner, "role-edit-off")
    const response = await owner.send(editPath(org, "role"))
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
    await expectPrivate(
      await owner.send(editPath(org, "role"), { permission: {} }),
      404,
      notFound
    )
  } finally {
    await site.close()
  }
})

test("reads only with ac:read and updates exact permissions with independent ac:update", async () => {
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
    await signup(owner, "roleeditowner")
    const email = await signup(actor, "roleeditactor")
    const assigneeEmail = await signup(assignee, "roleeditassignee")
    const opened = await createOrganization(owner, "role-edit-opened")
    await inviteMember(owner, actor, opened, email, () => otp)
    await inviteMember(owner, assignee, opened, assigneeEmail, () => otp)
    const other = await createOrganization(actor, "role-edit-other")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const seed = (
      client: Caller,
      organizationId: string,
      role: string,
      permission: Record<string, string[]>
    ) =>
      provider.createOrgRole({
        headers: client.sessionHeaders(),
        body: { organizationId, role, permission }
      })
    const initial = { invitation: ["cancel"] }
    const {
      roleData: { id }
    } = await seed(owner, opened, "reporting", initial)
    const {
      roleData: { id: otherId }
    } = await seed(actor, other, "reporting", { ac: ["read"] })
    await seed(owner, opened, "update-only", {
      ac: ["update"],
      invitation: ["create"]
    })
    const peoplePath = `${settings}/people/${opened}`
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
    await setRole(assigneeMembership.id, "reporting")
    const pending = await owner.send(peoplePath, {
      email: "role-edit-pending@example.test"
    })
    expect(pending.status).toBe(200)
    const path = editPath(opened, id)
    const expectedDetail = (
      permission: Record<string, string[]>,
      canUpdate: boolean
    ) => ({
      organizationId: opened,
      role: { id, role: "reporting", permission },
      canUpdate,
      ...(canUpdate && { editablePermissions: defaultStatements })
    })
    await expectPrivate(
      await actor.send(path),
      200,
      expectedDetail(initial, false)
    )
    await expectPrivate(
      await actor.send(path, { permission: {} }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(path),
      200,
      expectedDetail(initial, true)
    )
    await expectPrivate(await caller(site.origin).send(path), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectPrivate(
      await owner.send(path, undefined, { "Sec-Fetch-Site": "cross-site" }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(
        path,
        { permission: {} },
        { Origin: "https://foreign.example.test" }
      ),
      403,
      forbidden
    )
    for (const missingPath of [
      editPath(other, id),
      editPath(opened, otherId),
      editPath(opened, "missing-role")
    ]) {
      await expectPrivate(await actor.send(missingPath), 404, notFound)
      await expectPrivate(
        await owner.send(missingPath, { permission: {} }),
        404,
        notFound
      )
    }
    await setRole(actorMembership.id, "update-only")
    const peopleBefore = await snapshot(owner, peoplePath)
    const sessionBefore = await snapshot(actor, sessionPath)
    const ownerSession = await snapshot(owner, sessionPath)
    const otherBefore = await snapshot(actor, editPath(other, otherId))
    expect(sessionBefore).toMatchObject({
      session: { activeOrganizationId: other }
    })
    await expectPrivate(await actor.send(path), 403, forbidden)
    await expectPrivate(await actor.send(roles(opened)), 403, forbidden)
    await expectPrivate(
      await actor.send(path, {
        permission: { invitation: ["create", "cancel"] }
      }),
      403,
      forbidden
    )
    await expectPrivate(
      await actor.send(path, { permission: { ac: ["read"] } }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(path),
      200,
      expectedDetail(initial, true)
    )
    const receipt = { organizationId: opened, roleId: id, action: "update" }
    const replacement = { invitation: ["create"] }
    await expectPrivate(
      await actor.send(path, { permission: replacement }),
      200,
      receipt
    )
    await expectPrivate(await actor.send(path), 403, forbidden)
    await expectPrivate(
      await owner.send(path),
      200,
      expectedDetail(replacement, true)
    )
    await expectPrivate(
      await actor.send(path, { permission: {} }),
      200,
      receipt
    )
    await expectPrivate(await owner.send(path), 200, expectedDetail({}, true))
    const stored = await snapshot(owner, roles(opened))
    expect(stored).toStrictEqual({
      organizationId: opened,
      roles: [
        { id, role: "reporting", permissionCount: 0 },
        { id: expect.any(String), role: "update-only", permissionCount: 2 }
      ]
    })
    expect(await snapshot(actor, editPath(other, otherId))).toStrictEqual(
      otherBefore
    )
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBefore)
    expect(await snapshot(actor, sessionPath)).toStrictEqual(sessionBefore)
    expect(await snapshot(owner, sessionPath)).toStrictEqual(ownerSession)
  } finally {
    await site.close()
  }
})

test("rejects rename (including unchanged name), scope fields and invalid permissions without writing", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    await signup(owner, "roleeditinvalid")
    const org = await createOrganization(owner, "role-edit-invalid")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const { roleData } = await provider.createOrgRole({
      headers: owner.sessionHeaders(),
      body: {
        organizationId: org,
        role: "reporting",
        permission: { invitation: ["create"] }
      }
    })
    const path = editPath(org, roleData.id)
    const before = await snapshot(owner, roles(org))
    for (const body of [
      null,
      [],
      {},
      { permission: null },
      { permission: [] },
      { permission: {}, roleName: "reporting" },
      { permission: {}, roleName: "different" },
      { permission: {}, roleId: roleData.id },
      { permission: {}, organizationId: org },
      { permission: {}, additionalFields: {} },
      { permission: { arbitrary: ["read"] } },
      { permission: { invitation: ["unknown"] } },
      { permission: { invitation: ["create", "create"] } }
    ]) {
      await expectPrivate(await owner.send(path, body), 400, invalid)
    }
    await expectPrivate(
      await owner.send(
        path,
        { permission: {} },
        { "Content-Type": "text/plain" }
      ),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?roleName=reporting`),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}/extra`, { permission: {} }),
      404,
      notFound
    )
    expect(await snapshot(owner, roles(org))).toStrictEqual(before)
  } finally {
    await site.close()
  }
})

const scope = { organizationId: "opened", roleId: "reporting-id" }
const permission = { invitation: ["create"] }
const record = {
  organizationId: scope.organizationId,
  id: scope.roleId,
  role: "reporting",
  permission
}
const receipt = { success: true, roleData: record }
const faults = [
  {
    scenario: "wrong organization",
    result: { ...receipt, roleData: { ...record, organizationId: "other" } },
    checks: 0
  },
  {
    scenario: "wrong role ID",
    result: { ...receipt, roleData: { ...record, id: "other-id" } },
    checks: 0
  },
  {
    scenario: "changed role name",
    result: { ...receipt, roleData: { ...record, role: "renamed" } },
    checks: 0
  },
  {
    scenario: "wrong grants",
    result: { ...receipt, roleData: { ...record, permission: {} } },
    checks: 0
  },
  { scenario: "unconfirmed persistence", result: receipt, checks: 1 },
  {
    scenario: "failed confirmation read",
    result: receipt,
    checks: 1,
    throws: true
  },
  {
    scenario: "lost provider receipt",
    result: new Error("receipt lost"),
    checks: 0
  }
]

type Dependencies = Parameters<
  typeof createFixtureOrganizationDynamicRoleEdit
>[0]
const readSession = () =>
  Promise.resolve({ user: { id: "actor" }, session: { userId: "actor" } })

test.each(faults)(
  "does not leak detail or retry an update after $scenario",
  async ({ result, checks, throws }) => {
    const updateOrgRole = vi.fn<Dependencies["updateOrgRole"]>(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result)
    )
    const getOrgRole = vi.fn<Dependencies["getOrgRole"]>()
    const confirmRole = vi.fn<Dependencies["confirmRole"]>(() => {
      if (throws) throw new Error("read failed")
      return false
    })
    const handle = createFixtureOrganizationDynamicRoleEdit({
      readSession,
      hasPermission: () => Promise.resolve({ success: true }),
      getOrgRole,
      updateOrgRole,
      readRoleName: () => record.role,
      confirmRole,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const resultResponse = await handle(
      new Request(
        `http://127.0.0.1${editPath(scope.organizationId, scope.roleId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ permission })
        }
      ),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(resultResponse, 503, { code: "UNCONFIRMED" })
    expect(updateOrgRole).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: { ...scope, data: { permission } }
    })
    expect(getOrgRole).not.toHaveBeenCalled()
    expect(confirmRole.mock.calls).toStrictEqual(checks ? [[record]] : [])
  }
)

test.each([
  {
    scenario: "revoked read access",
    role: record,
    status: 403,
    response: forbidden
  },
  {
    scenario: "a cross-scope provider record",
    role: { ...record, organizationId: "other" },
    status: 503,
    response: { code: "UNAVAILABLE" }
  }
])("returns no detail after $scenario", async ({ role, status, response }) => {
  const getOrgRole = vi.fn<Dependencies["getOrgRole"]>(() =>
    Promise.resolve(role)
  )
  const updateOrgRole = vi.fn<Dependencies["updateOrgRole"]>()
  const handle = createFixtureOrganizationDynamicRoleEdit({
    readSession,
    hasPermission: ({ body }) =>
      Promise.resolve({
        success: body.permissions["ac"]?.includes("update") === true
      }),
    getOrgRole,
    updateOrgRole,
    readRoleName: () => undefined,
    confirmRole: () => false,
    serialize: createInvitationDecisionQueue()
  })
  const sessionHeaders = new Headers()
  const result = await handle(
    new Request(
      `http://127.0.0.1${editPath(scope.organizationId, scope.roleId)}`
    ),
    { exact: true, sameSite: true, sessionHeaders }
  )
  await expectPrivate(result, status, response)
  expect(getOrgRole).toHaveBeenCalledExactlyOnceWith({
    headers: sessionHeaders,
    query: scope
  })
  expect(updateOrgRole).not.toHaveBeenCalled()
})
