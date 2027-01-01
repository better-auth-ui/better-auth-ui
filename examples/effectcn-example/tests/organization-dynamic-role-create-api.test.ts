import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import { createFixtureOrganizationDynamicRoleCreate } from "../server/organization-dynamic-role-create.ts"

const settings = "/api/auth/organization-settings"
const catalogue = `${settings}/dynamic-roles`
const roles = (organizationId: string) => `${catalogue}/${organizationId}`
const createPath = (organizationId: string) =>
  `${settings}/dynamic-role-create/${organizationId}`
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
const reporting = { role: "reporting", permission: { invitation: ["create"] } }

test("keeps the new options and create endpoint off without trusted opt-in", async () => {
  const site = await startExample(fixtureOptions)
  try {
    const owner = caller(site.origin)
    await signup(owner, "rolewriteoff")
    const org = await createOrganization(owner, "role-write-off")
    await expectPrivate(await owner.send(createPath(org)), 404, notFound)
    const response = await owner.send(createPath(org), reporting)
    expect(response.status).toBe(404)
    await expectPrivate(response, 404, notFound)
  } finally {
    await site.close()
  }
})

test("separates create from catalogue read and offers only actions the scoped creator may delegate", async () => {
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
    await signup(owner, "rolewriteowner")
    const email = await signup(actor, "rolewriteactor")
    const opened = await createOrganization(owner, "role-write-opened")
    const path = createPath(opened)
    expect(
      (
        await actor.send("/api/auth/email-otp/send-verification-otp", {
          email,
          type: "email-verification"
        })
      ).status
    ).toBe(200)
    if (!otp) throw new Error("Missing synthetic OTP")
    expect(
      (await actor.send("/api/auth/email-otp/verify-email", { email, otp }))
        .status
    ).toBe(200)
    const invitationResponse = await owner.send(
      `${settings}/people/${opened}`,
      { email }
    )
    expect(invitationResponse.status).toBe(200)
    const { invitation } = (await invitationResponse.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await actor.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { invitationId: invitation.id, action: "accept" }
    )
    const active = await createOrganization(actor, "role-write-active")
    const activeBefore = await snapshot(actor, roles(active))
    const peoplePath = `${settings}/people/${opened}`
    const sessionPath = "/api/auth/get-session?disableRefresh=true"
    await expectPrivate(await actor.send(path), 403, forbidden)
    await expectPrivate(await actor.send(path, reporting), 403, forbidden)
    await expectPrivate(await actor.send(roles(opened)), 200, {
      organizationId: opened,
      roles: []
    })
    await expectPrivate(await owner.send(createPath(active)), 404, notFound)
    await expectPrivate(
      await owner.send(createPath(active), reporting),
      404,
      notFound
    )
    await expectPrivate(await owner.send(createPath("missing")), 404, notFound)
    await expectPrivate(await caller(site.origin).send(path), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectPrivate(
      await owner.send(path, undefined, { "Sec-Fetch-Site": "cross-site" }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(path, reporting, {
        Origin: "https://foreign.example.test"
      }),
      403,
      forbidden
    )
    await expectPrivate(
      await owner.send(`${path}?organizationId=${active}`),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(`${path}?organizationId=${active}`, reporting),
      400,
      invalid
    )

    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing trusted role fixture")
    const creator = { ac: ["create"], invitation: ["create"] }
    const { roleData } = await provider.createOrgRole({
      headers: owner.sessionHeaders(),
      body: { organizationId: opened, role: "create-only", permission: creator }
    })
    const { members } = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string }[]
    }
    const member = members.find((row) => row.email === email)
    if (!member) throw new Error("Missing synthetic membership")
    await provider.updateMemberRole({
      headers: owner.sessionHeaders(),
      body: { organizationId: opened, memberId: member.id, role: "create-only" }
    })
    const peopleBefore = await snapshot(owner, peoplePath)
    const sessionBefore = await snapshot(actor, sessionPath)
    expect(sessionBefore).toMatchObject({
      session: { activeOrganizationId: active }
    })
    const catalogueBefore = {
      organizationId: opened,
      roles: [{ id: roleData.id, role: "create-only", permissionCount: 2 }]
    }
    await expectPrivate(await actor.send(roles(opened)), 403, forbidden)
    await expectPrivate(await actor.send(path), 200, {
      organizationId: opened,
      permissions: creator
    })
    for (const permission of [
      { invitation: ["cancel"] },
      { ac: ["read"] },
      { invitation: ["create", "cancel"] }
    ]) {
      await expectPrivate(
        await actor.send(path, { role: "not-delegable", permission }),
        403,
        forbidden
      )
    }
    await expectPrivate(await owner.send(roles(opened)), 200, catalogueBefore)

    const response = await actor.send(path, {
      ...reporting,
      role: "  Reporting  "
    })
    const receipt = (await response.clone().json()) as { role: { id: string } }
    expect(receipt.role.id).toMatch(/^[\w-]{1,128}$/u)
    await expectPrivate(response, 201, {
      organizationId: opened,
      role: { id: receipt.role.id, role: "reporting", permissionCount: 1 }
    })
    await expectPrivate(await actor.send(roles(opened)), 403, forbidden)
    await expectPrivate(await actor.send(path, reporting), 409, {
      code: "ROLE_NAME_TAKEN"
    })
    await expectPrivate(await owner.send(roles(opened)), 200, {
      organizationId: opened,
      roles: [
        ...catalogueBefore.roles,
        { id: receipt.role.id, role: "reporting", permissionCount: 1 }
      ]
    })
    expect(await snapshot(actor, roles(active))).toStrictEqual(activeBefore)
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBefore)
    expect(await snapshot(actor, sessionPath)).toStrictEqual(sessionBefore)
  } finally {
    await site.close()
  }
})

test("rejects noncanonical grants and extra fields without writing or changing selection", async () => {
  const site = await startExample(optedIn)
  try {
    const owner = caller(site.origin)
    await signup(owner, "rolewriteinvalid")
    const opened = await createOrganization(owner, "role-write-invalid")
    const path = createPath(opened)
    const sessionPath = "/api/auth/get-session?disableRefresh=true"
    const peoplePath = `${settings}/people/${opened}`
    const before = await snapshot(owner, sessionPath)
    const peopleBefore = await snapshot(owner, peoplePath)
    for (const body of [
      null,
      [],
      { ...reporting, organizationId: opened },
      { ...reporting, policy: {} },
      { ...reporting, additionalFields: {} },
      { role: "", permission: {} },
      { role: "two,roles", permission: {} },
      { role: "constructor", permission: {} },
      { ...reporting, permission: null },
      { ...reporting, permission: { arbitrary: ["read"] } },
      { ...reporting, permission: { invitation: ["invalid"] } },
      { ...reporting, permission: { invitation: ["create", "create"] } },
      { ...reporting, permission: { invitation: [3] } }
    ]) {
      await expectPrivate(await owner.send(path, body), 400, invalid)
    }
    await expectPrivate(
      await owner.send(path, reporting, { "Content-Type": "text/plain" }),
      400,
      invalid
    )
    await expectPrivate(
      await owner.send(path, { ...reporting, role: "OWNER" }),
      409,
      { code: "ROLE_NAME_TAKEN" }
    )
    await expectPrivate(
      await owner.send(`${path}/extra`, reporting),
      404,
      notFound
    )
    expect(await snapshot(owner, roles(opened))).toStrictEqual({
      organizationId: opened,
      roles: []
    })
    expect(await snapshot(owner, sessionPath)).toStrictEqual(before)
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBefore)
  } finally {
    await site.close()
  }
})

const organizationId = "opened"
const roleRecord = { organizationId, id: "role-id", ...reporting }
const providerResult = { success: true, roleData: roleRecord }
const confirmationCases = [
  {
    label: "a missing persisted row",
    provider: providerResult,
    confirm: () => false,
    checks: 1
  },
  {
    label: "a failed persisted read",
    provider: providerResult,
    confirm: () => {
      throw new Error("read failed")
    },
    checks: 1
  },
  {
    label: "a mismatched scope",
    provider: {
      ...providerResult,
      roleData: { ...roleRecord, organizationId: "other" }
    },
    confirm: () => true,
    checks: 0
  },
  {
    label: "mismatched grants",
    provider: {
      ...providerResult,
      roleData: { ...roleRecord, permission: { invitation: ["cancel"] } }
    },
    confirm: () => true,
    checks: 0
  },
  {
    label: "a lost provider result",
    provider: new Error("no receipt"),
    confirm: () => true,
    checks: 0
  }
]
type Dependencies = Parameters<
  typeof createFixtureOrganizationDynamicRoleCreate
>[0]

test.each(confirmationCases)(
  "does not retry or confirm creation after $label",
  async ({ provider, confirm, checks }) => {
    const createOrgRole = vi.fn<Dependencies["createOrgRole"]>(() =>
      provider instanceof Error
        ? Promise.reject(provider)
        : Promise.resolve(provider)
    )
    const confirmRole = vi.fn<Dependencies["confirmRole"]>(confirm)
    const handle = createFixtureOrganizationDynamicRoleCreate({
      readSession: () =>
        Promise.resolve({
          user: { id: "actor" },
          session: { userId: "actor" }
        }),
      hasPermission: () => Promise.resolve({ success: true }),
      createOrgRole,
      confirmRole,
      serialize: createInvitationDecisionQueue()
    })
    const sessionHeaders = new Headers()
    const response = await handle(
      new Request(`http://127.0.0.1${createPath(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reporting)
      }),
      { exact: true, sameSite: true, sessionHeaders }
    )
    await expectPrivate(response, 503, { code: "UNCONFIRMED" })
    expect(createOrgRole).toHaveBeenCalledExactlyOnceWith({
      headers: sessionHeaders,
      body: { organizationId, ...reporting }
    })
    expect(confirmRole.mock.calls).toStrictEqual(checks ? [[roleRecord]] : [])
  }
)
