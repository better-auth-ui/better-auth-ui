import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { organization } from "better-auth/plugins"
import { Array, Clock, Effect, Option, Order } from "effect"
import { DatabaseSync } from "node:sqlite"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import type { OrganizationCapacityPolicy } from "../server/organization-capacity-policy.ts"
import { createFixtureOrganizationPeople } from "../server/organization-people.ts"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const peoplePage = (slug: string) => `/organization/@${slug}/people`

type CallOptions = {
  readonly body?: unknown
  readonly raw?: string
  readonly origin?: string
}

function browser(origin: string) {
  let cookie = ""
  return async (path: string, options: CallOptions = {}) => {
    const body =
      options.raw ??
      (options.body === undefined ? undefined : JSON.stringify(options.body))
    const response = await fetch(`${origin}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(options.origin !== undefined && { Origin: options.origin })
      },
      ...(body !== undefined && { body }),
      redirect: "manual"
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length > 0) {
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    }
    return response
  }
}

function expectPrivate(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
}

async function expectJson(response: Response, status: number, value: unknown) {
  expectPrivate(response, status)
  expect(response.headers.has("Location")).toBe(false)
  expect(await response.json()).toStrictEqual(value)
}

async function signUp(
  call: ReturnType<typeof browser>,
  origin: string,
  username: string
) {
  const response = await call("/api/auth/sign-up/email", {
    origin,
    body: {
      username,
      name: username,
      email: `${username}@example.test`,
      password: fixture.password
    }
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
}

async function createOrganization(
  call: ReturnType<typeof browser>,
  origin: string,
  slug: string
) {
  const response = await call(settings, {
    origin,
    body: { action: "create", slug, name: slug }
  })
  expectPrivate(response, 200)
  const { activeOrganizationId } = (await response.json()) as {
    activeOrganizationId: string
  }
  return { id: activeOrganizationId, name: slug, slug }
}

const readSession = async (call: ReturnType<typeof browser>) => {
  const response = await call("/api/auth/get-session?disableRefresh=true")
  expect(response.status).toBe(200)
  return (await response.json()) as unknown
}

const openServer = (organizationCapacityPolicy?: OrganizationCapacityPolicy) =>
  startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    ...(organizationCapacityPolicy && { organizationCapacityPolicy }),
    renderOrganizationDocument: () => Promise.resolve('<main id="app"></main>')
  })

test.each([
  { organizationId: "active", userId: "viewer" },
  { organizationId: "opened", userId: "someone-else" },
  {}
])(
  "omits viewer identity when provider membership scope cannot be confirmed: %j",
  async (identity) => {
    const member = {
      id: "member",
      role: "member",
      user: { name: "Viewer", email: "viewer@example.test" }
    }
    const listInvitations = vi
      .fn<() => Promise<never[]>>()
      .mockResolvedValue([])
    const handle = createFixtureOrganizationPeople({
      provider: {
        hasPermission: () => Promise.resolve({ success: false }),
        getActiveMemberRole: () => Promise.resolve({ role: "member" }),
        listMembers: () =>
          Promise.resolve({
            members: [{ ...member, ...identity }],
            total: 1
          }),
        listInvitations,
        createInvitation: () => Promise.reject(new Error("Unexpected write"))
      },
      readSession: () =>
        Promise.resolve({
          session: { userId: "viewer", activeOrganizationId: "active" },
          user: { id: "viewer", email: member.user.email }
        })
    })
    for (const search of ["", "?limit=1&offset=0"]) {
      const response = await handle(
        new Request(`http://127.0.0.1${people("opened")}${search}`),
        {
          exact: true,
          sameSite: true,
          sessionHeaders: new Headers({ Cookie: "test=fixture" })
        }
      )
      expectPrivate(response, 200)
      expect(await response.json()).toStrictEqual({
        organizationId: "opened",
        members: [{ id: member.id, role: member.role, ...member.user }],
        invitations: [],
        canInvite: false,
        ...(search && { memberPage: { limit: 1, offset: 0, total: 1 } })
      })
      expect(listInvitations).not.toHaveBeenCalled()
    }
  }
)

test("advertises the owner's canonical invitation roles only when discovery is enabled", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    exposeOrganizationInvitationRoles: true
  })
  try {
    const owner = browser(server.origin)
    await signUp(owner, server.origin, "roles.discovery")
    const opened = await createOrganization(owner, server.origin, "opened")
    await createOrganization(owner, server.origin, "active")
    await expectJson(await owner(people(opened.id)), 200, {
      organizationId: opened.id,
      viewerMembership: { id: expect.any(String), canLeave: false },
      members: [
        {
          id: expect.any(String),
          email: "roles.discovery@example.test",
          name: "roles.discovery",
          role: "owner"
        }
      ],
      invitations: [],
      canInvite: true,
      assignableRoles: ["owner", "admin", "member"]
    })
  } finally {
    await server.close()
  }
})

test("persists explicit static roles and authorizes against the opened organization on every send", async () => {
  let verificationCode: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    exposeOrganizationInvitationRoles: true,
    organizationCapacityPolicy: { membershipLimit: 3, invitationLimit: 3 },
    captureVerificationOtp: (code) => {
      verificationCode = code
    }
  })
  try {
    const { origin } = server
    const owner = browser(origin)
    const admin = browser(origin)
    const member = browser(origin)
    const outsider = browser(origin)
    await signUp(owner, origin, "roles.owner")
    await signUp(outsider, origin, "roles.outsider")
    const opened = await createOrganization(owner, origin, "opened")
    const ownerActive = await createOrganization(owner, origin, "owner-active")
    const path = people(opened.id)
    const post = (call: ReturnType<typeof browser>, body: unknown) =>
      call(path, { origin, body })
    const send = async (
      call: ReturnType<typeof browser>,
      email: string,
      selectedRole: "owner" | "admin" | "member"
    ) => {
      const response = await post(call, { email, selectedRole })
      expectPrivate(response, 200)
      expect(response.headers.has("Location")).toBe(false)
      const result = (await response.json()) as {
        invitation: { id: string; createdAt: string }
      }
      expect(result).toStrictEqual({
        organizationId: opened.id,
        invitation: {
          id: expect.any(String),
          email,
          role: selectedRole,
          status: "pending",
          createdAt: expect.any(String)
        }
      })
      return result.invitation
    }
    const join = async (
      recipient: ReturnType<typeof browser>,
      selectedRole: "admin" | "member"
    ) => {
      const name = `roles.${selectedRole}`
      const email = `${name}@example.test`
      await signUp(recipient, origin, name)
      const sent = await recipient(
        "/api/auth/email-otp/send-verification-otp",
        {
          origin,
          body: { email, type: "email-verification" }
        }
      )
      expect(sent.status).toBe(200)
      await sent.body?.cancel()
      expect(verificationCode).toBeTypeOf("string")
      const verified = await recipient("/api/auth/email-otp/verify-email", {
        origin,
        body: { email, otp: verificationCode }
      })
      verificationCode = undefined
      expect(verified.status).toBe(200)
      await verified.body?.cancel()
      const { id } = await send(owner, email, selectedRole)
      await expectJson(
        await recipient(`${settings}/user-invitations/accept`, {
          origin,
          body: { invitationId: id }
        }),
        200,
        { action: "accept", invitationId: id }
      )
      return createOrganization(recipient, origin, `${selectedRole}-active`)
    }
    const adminActive = await join(admin, "admin")
    const memberActive = await join(member, "member")
    const sessions = () =>
      Promise.all(Array.map([owner, admin, member, outsider], readSession))
    const before = await sessions()
    for (const [index, organizationId] of [
      ownerActive.id,
      adminActive.id,
      memberActive.id
    ].entries()) {
      expect(before[index]).toMatchObject({
        session: { activeOrganizationId: organizationId }
      })
    }

    const snapshot = async (
      call: ReturnType<typeof browser>,
      organizationId = opened.id
    ) => {
      const response = await call(people(organizationId))
      expectPrivate(response, 200)
      return (await response.json()) as {
        invitations: unknown[]
        capacity?: unknown
      }
    }
    const initial = await snapshot(owner)
    const adminSnapshot = await snapshot(admin)
    const { capacity, ...shared } = adminSnapshot
    expect(initial).toMatchObject({
      assignableRoles: ["owner", "admin", "member"],
      capacity: { membershipFull: true, invitationLimitReached: false }
    })
    expect(shared).toMatchObject({
      canInvite: true,
      assignableRoles: ["admin", "member"]
    })
    expect(capacity).toStrictEqual(initial.capacity)
    const memberSnapshot = await snapshot(member)
    expect(memberSnapshot).toStrictEqual({
      ...shared,
      invitations: [],
      viewerMembership: { id: expect.any(String), canLeave: true },
      canInvite: false,
      assignableRoles: []
    })
    await expectJson(await outsider(path), 404, { code: "NOT_FOUND" })

    const email = "roles.denied@example.test"
    for (const body of [
      { email, role: "owner" },
      { email, selectedRole: "member", role: "owner" },
      { email, selectedRole: "member", userId: "fixture-user" },
      { email, selectedRole: "member", organizationId: ownerActive.id },
      { email, selectedRoles: ["member"] },
      { email, selectedRole: ["member"] },
      { email, selectedRole: "member,admin" },
      { email, selectedRole: "Owner" },
      { email, selectedRole: " member " },
      { email, selectedRole: "custom" },
      { email, selectedRole: null }
    ]) {
      await expectJson(await post(owner, body), 400, { code: "INVALID_INPUT" })
      await expectJson(await owner(path), 200, initial)
    }
    for (const call of [admin, member]) {
      await expectJson(
        await post(call, { email, selectedRole: "owner" }),
        403,
        {
          code: "FORBIDDEN"
        }
      )
      await expectJson(await owner(path), 200, initial)
    }
    await expectJson(
      await post(member, { email, selectedRole: "member" }),
      403,
      {
        code: "FORBIDDEN"
      }
    )
    await expectJson(
      await post(outsider, { email, selectedRole: "member" }),
      404,
      {
        code: "NOT_FOUND"
      }
    )
    await expectJson(
      await owner(path, { body: { email, selectedRole: "owner" } }),
      403,
      {
        code: "FORBIDDEN"
      }
    )
    const raw = await owner("/api/auth/organization/invite-member", {
      origin,
      body: { email, role: "owner", organizationId: opened.id }
    })
    expect(raw.status).toBe(404)
    await raw.body?.cancel()
    await expectJson(await owner(path), 200, initial)

    const sentOwner = await send(owner, "new.owner@example.test", "owner")
    const sentAdmin = await send(admin, "new.admin@example.test", "admin")
    const sentMember = await send(admin, "new.member@example.test", "member")
    const full = await snapshot(owner)
    expect(full).toStrictEqual({
      ...initial,
      invitations: expect.arrayContaining([
        ...initial.invitations,
        { ...sentOwner, canResend: true },
        { ...sentAdmin, canResend: true },
        { ...sentMember, canResend: true }
      ]),
      capacity: { membershipFull: true, invitationLimitReached: true }
    })
    const adminInvitations = (await snapshot(admin)).invitations
    expect(adminInvitations).toStrictEqual(
      expect.arrayContaining([
        { ...sentAdmin, canResend: true },
        { ...sentMember, canResend: true }
      ])
    )
    expect(adminInvitations).not.toContainEqual(
      expect.objectContaining({ id: sentOwner.id })
    )
    expect((await snapshot(member)).invitations).toStrictEqual([])
    expect(full.invitations).toHaveLength(initial.invitations.length + 3)
    await expectJson(
      await post(admin, { email, selectedRole: "member" }),
      409,
      {
        code: "INVITATION_LIMIT_REACHED"
      }
    )
    await expectJson(await owner(path), 200, full)
    for (const [call, id] of [
      [owner, ownerActive.id],
      [admin, adminActive.id],
      [member, memberActive.id]
    ] as const) {
      expect((await snapshot(call, id)).invitations).toStrictEqual([])
    }
    expect(await sessions()).toStrictEqual(before)
  } finally {
    await server.close()
  }
}, 15_000)

test.each([
  { organizationId: "wrong-org", role: "admin", multi: false },
  { organizationId: "opened", role: "member", multi: false },
  { organizationId: "wrong-org", role: "member,admin", multi: true },
  { organizationId: "opened", role: "admin,member", multi: true },
  { organizationId: "opened", role: "member", multi: true }
])(
  "rejects a provider receipt with mismatched scope or role: %j",
  async ({ organizationId, role, multi }) => {
    const invitation = {
      organizationId,
      role,
      id: "not-persisted",
      email: "roles.receipt@example.test",
      status: "pending",
      createdAt: new Date(0),
      expiresAt: new Date(0)
    }
    const createInvitation = vi.fn<() => Promise<typeof invitation>>(() =>
      Promise.resolve(invitation)
    )
    const handle = createFixtureOrganizationPeople({
      provider: {
        hasPermission: () => Promise.resolve({ success: true }),
        getActiveMemberRole: () => Promise.resolve({ role: "owner" }),
        listMembers: () => Promise.resolve({ members: [], total: 0 }),
        listInvitations: () => Promise.resolve([]),
        createInvitation
      },
      readSession: () =>
        Promise.resolve({ session: { userId: "user" }, user: { id: "user" } }),
      ...(multi && { organizationAllowMultipleRoles: true })
    })
    const headers = new Headers({ Cookie: "test=fixture" })
    const call = (body?: unknown) =>
      handle(
        new Request(
          `http://127.0.0.1${people("opened")}`,
          body === undefined
            ? undefined
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
              }
        ),
        { exact: true, sameSite: true, sessionHeaders: headers }
      )
    const email = "roles.receipt@example.test"
    const selectedRoles = ["member", "admin"]
    await expectJson(
      await call(
        multi ? { email, selectedRoles } : { email, selectedRole: "admin" }
      ),
      503,
      { code: "UNAVAILABLE" }
    )
    expect(createInvitation).toHaveBeenCalledExactlyOnceWith({
      headers,
      body: {
        organizationId: "opened",
        email,
        role: multi ? selectedRoles : "admin"
      }
    })
    await expectJson(await call(), 200, {
      organizationId: "opened",
      members: [],
      invitations: [],
      canInvite: true,
      ...(multi && {
        allowMultipleRoles: true,
        assignableRoles: ["owner", "admin", "member"]
      })
    })
  }
)

test("a scoped role lookup outage never downgrades an explicit invitation", async () => {
  const email = "legacy@example.test"
  const headers = new Headers({ Cookie: "test=fixture" })
  const invitation = {
    organizationId: "opened",
    id: "saved",
    email,
    role: "member",
    status: "pending",
    createdAt: new Date(0),
    expiresAt: new Date(0)
  }
  const getActiveMemberRole = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error("Role lookup unavailable"))
  )
  const createInvitation = vi.fn<() => Promise<typeof invitation>>(() =>
    Promise.resolve(invitation)
  )
  const handle = createFixtureOrganizationPeople({
    provider: {
      hasPermission: () => Promise.resolve({ success: true }),
      getActiveMemberRole,
      listMembers: () => Promise.resolve({ members: [], total: 0 }),
      listInvitations: () => Promise.resolve([]),
      createInvitation
    },
    readSession: () =>
      Promise.resolve({ session: { userId: "user" }, user: { id: "user" } })
  })
  const post = (body: unknown) =>
    handle(
      new Request(`http://127.0.0.1${people("opened")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }),
      { exact: true, sameSite: true, sessionHeaders: headers }
    )
  await expectJson(await post({ email, selectedRole: "member" }), 503, {
    code: "UNAVAILABLE"
  })
  expect(getActiveMemberRole).toHaveBeenCalledExactlyOnceWith({
    headers,
    query: { organizationId: "opened" }
  })
  expect(createInvitation).not.toHaveBeenCalled()
  await expectJson(await post({ email }), 200, {
    organizationId: "opened",
    invitation: {
      id: "saved",
      email,
      role: "member",
      status: "pending",
      createdAt: new Date(0).toISOString()
    }
  })
  expect(getActiveMemberRole).toHaveBeenCalledTimes(1)
  expect(createInvitation).toHaveBeenCalledExactlyOnceWith({
    headers,
    body: { organizationId: "opened", email, role: "member" }
  })
})

test.each([
  { providerRole: "admin,owner", permission: true, canInvite: true },
  {
    providerRole: "owner,custom",
    permission: true,
    canInvite: true,
    multi: true
  },
  {
    providerRole: "admin,admin",
    permission: true,
    canInvite: true,
    multi: true
  },
  {
    providerRole: "admin, member",
    permission: true,
    canInvite: true,
    multi: true
  },
  { providerRole: "custom", permission: true, canInvite: true },
  { providerRole: "owner", permission: false, canInvite: false },
  { providerRole: "owner", permission: "true", canInvite: false }
])(
  "fails closed for explicit selection without a canonical scoped role and permission: %j",
  async ({ providerRole, permission, canInvite, multi = false }) => {
    const createInvitation = vi.fn<() => Promise<never>>(() =>
      Promise.reject(new Error("Unexpected write"))
    )
    const handle = createFixtureOrganizationPeople({
      provider: {
        hasPermission: () => Promise.resolve({ success: permission }),
        getActiveMemberRole: () => Promise.resolve({ role: providerRole }),
        listMembers: () => Promise.resolve({ members: [], total: 0 }),
        listInvitations: () => Promise.resolve([]),
        createInvitation
      },
      readSession: () =>
        Promise.resolve({ session: { userId: "user" }, user: { id: "user" } }),
      exposeOrganizationInvitationRoles: true,
      ...(multi && { organizationAllowMultipleRoles: true })
    })
    const target = `http://127.0.0.1${people("opened")}`
    const checks = {
      exact: true,
      sameSite: true,
      sessionHeaders: new Headers({ Cookie: "test=fixture" })
    }
    const snapshot = {
      organizationId: "opened",
      members: [],
      invitations: [],
      assignableRoles: [],
      ...(multi && { allowMultipleRoles: true }),
      canInvite
    }
    await expectJson(await handle(new Request(target), checks), 200, snapshot)
    await expectJson(
      await handle(
        new Request(target, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "roles.denied@example.test",
            ...(multi
              ? { selectedRoles: ["member", "admin"] }
              : { selectedRole: "member" })
          })
        }),
        checks
      ),
      403,
      { code: "FORBIDDEN" }
    )
    expect(createInvitation).not.toHaveBeenCalled()
    await expectJson(await handle(new Request(target), checks), 200, snapshot)
  }
)

const capacitySnapshot = (
  organizationId: string,
  invitations: unknown,
  invitationLimitReached: boolean
) => ({
  organizationId,
  viewerMembership: { id: expect.any(String), canLeave: false },
  members: [
    {
      id: expect.any(String),
      email: "capacity.owner@example.test",
      name: "capacity.owner",
      role: "owner"
    }
  ],
  invitations,
  canInvite: true,
  capacity: { membershipFull: true, invitationLimitReached }
})

test("configured People eligibility is scoped to the opened organization and counts only live pending invitations", async () => {
  const server = await openServer({ membershipLimit: 1, invitationLimit: 1 })
  try {
    const owner = browser(server.origin)
    const outsider = browser(server.origin)
    await signUp(owner, server.origin, "capacity.owner")
    await signUp(outsider, server.origin, "capacity.outsider")
    const opened = await createOrganization(owner, server.origin, "opened")
    const active = await createOrganization(owner, server.origin, "active")
    const sessions = await Promise.all([
      readSession(owner),
      readSession(outsider)
    ])
    expect(sessions[0]).toMatchObject({
      session: { activeOrganizationId: active.id }
    })
    const get = (id: string) => owner(people(id))
    const post = (id: string, email: string) =>
      owner(people(id), { origin: server.origin, body: { email } })
    const send = async (id: string, email: string) => {
      const response = await post(id, email)
      expectPrivate(response, 200)
      const payload = (await response.json()) as { invitation: { id: string } }
      expect(payload).toStrictEqual({
        organizationId: id,
        invitation: {
          id: expect.any(String),
          email,
          role: "member",
          status: "pending",
          createdAt: expect.any(String)
        }
      })
      return payload.invitation
    }
    const state = async () => {
      const responses = await Promise.all([get(opened.id), get(active.id)])
      return Promise.all(
        responses.map((response) => {
          expectPrivate(response, 200)
          return response.json() as Promise<{ invitations: unknown[] }>
        })
      )
    }

    const activeInvite = await send(active.id, "active@example.test")
    await expectJson(await outsider(people(opened.id)), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(
      await get(opened.id),
      200,
      capacitySnapshot(opened.id, [], false)
    )
    const openedInvite = await send(opened.id, "opened@example.test")
    const beforeDenial = await state()
    expect(beforeDenial).toStrictEqual([
      capacitySnapshot(opened.id, [{ ...openedInvite, canResend: true }], true),
      capacitySnapshot(active.id, [{ ...activeInvite, canResend: true }], true)
    ])
    await expectJson(await post(opened.id, "over-cap@example.test"), 409, {
      code: "INVITATION_LIMIT_REACHED"
    })
    expect(await state()).toStrictEqual(beforeDenial)
    expect(
      await Promise.all([readSession(owner), readSession(outsider)])
    ).toStrictEqual(sessions)

    vi.setSystemTime(
      Effect.runSync(Clock.currentTimeMillis) + 3 * 24 * 60 * 60 * 1000
    )
    await expectJson(
      await get(opened.id),
      200,
      capacitySnapshot(
        opened.id,
        [{ ...openedInvite, canResend: false }],
        false
      )
    )
    const replacement = await send(opened.id, "replacement@example.test")
    const afterExpiry = await state()
    expect(afterExpiry).toStrictEqual([
      capacitySnapshot(
        opened.id,
        expect.arrayContaining([
          { ...openedInvite, canResend: false },
          { ...replacement, canResend: true }
        ]),
        true
      ),
      capacitySnapshot(
        active.id,
        [{ ...activeInvite, canResend: false }],
        false
      )
    ])
    const [openedAfterExpiry] = afterExpiry
    expect(openedAfterExpiry?.invitations).toHaveLength(2)
    expect(
      await Promise.all([readSession(owner), readSession(outsider)])
    ).toStrictEqual(sessions)
  } finally {
    vi.useRealTimers()
    await server.close()
  }
})

test("a zero invitation limit denies the first send without changing People or the active session", async () => {
  const server = await openServer({ invitationLimit: 0 })
  try {
    const owner = browser(server.origin)
    await signUp(owner, server.origin, "no.invites")
    const opened = await createOrganization(owner, server.origin, "opened")
    const active = await createOrganization(owner, server.origin, "active")
    const before = await readSession(owner)
    expect(before).toMatchObject({
      session: { activeOrganizationId: active.id }
    })
    const expected = {
      organizationId: opened.id,
      viewerMembership: { id: expect.any(String), canLeave: false },
      members: [
        {
          id: expect.any(String),
          email: "no.invites@example.test",
          name: "no.invites",
          role: "owner"
        }
      ],
      invitations: [],
      canInvite: true,
      capacity: { invitationLimitReached: true }
    }
    const beforeDenial = await owner(people(opened.id))
    expectPrivate(beforeDenial, 200)
    const snapshot: unknown = await beforeDenial.json()
    await expectJson(
      await owner(people(opened.id), {
        origin: server.origin,
        body: { email: "denied@example.test" }
      }),
      409,
      { code: "INVITATION_LIMIT_REACHED" }
    )
    await expectJson(await owner(people(opened.id)), 200, snapshot)
    expect(snapshot).toStrictEqual(expected)
    expect(await readSession(owner)).toStrictEqual(before)
  } finally {
    await server.close()
  }
})

test.each([
  [
    { membershipLimit: 0 },
    "Organization membership limit must be a positive safe integer."
  ],
  [
    { membershipLimit: 1.5 },
    "Organization membership limit must be a positive safe integer."
  ],
  [
    { invitationLimit: -1 },
    "Organization invitation limit must be a nonnegative safe integer."
  ],
  [
    { invitationLimit: Number.POSITIVE_INFINITY },
    "Organization invitation limit must be a nonnegative safe integer."
  ]
] as const)(
  "rejects invalid disposable organization capacity %j",
  async (policy, message) => {
    await expect(
      (async () => {
        const server = await openServer(policy)
        await server.close()
      })()
    ).rejects.toThrow(message)
  }
)

test("renders the People document for the opened organization without switching the session", async () => {
  const server = await openServer()
  try {
    const owner = browser(server.origin)
    await signUp(owner, server.origin, "people.owner")
    const opened = await createOrganization(owner, server.origin, "opened")
    const active = await createOrganization(owner, server.origin, "active")
    const before = await readSession(owner)
    expect(before).toMatchObject({
      session: { activeOrganizationId: active.id }
    })

    for (const path of [
      peoplePage(opened.slug),
      `/organization/@${opened.slug}/settings`
    ]) {
      const response = await owner(path)
      expectPrivate(response, 200)
      expect(await response.text()).toContain(
        `data-organization-context="${encodeURIComponent(JSON.stringify(opened))}"`
      )
    }
    const signedOut = await browser(server.origin)(peoplePage(opened.slug))
    expectPrivate(signedOut, 303)
    expect(signedOut.headers.get("Location")).toBe("/auth/sign-in")
    expect(await signedOut.text()).toBe("")
    expect(await readSession(owner)).toStrictEqual(before)
  } finally {
    await server.close()
  }
})

test("persists a member invitation only in the opened organization and rejects invalid and unauthorized requests", async () => {
  const server = await openServer()
  const clock = vi.spyOn(Date, "now")
  try {
    const owner = browser(server.origin)
    const outsider = browser(server.origin)
    await signUp(owner, server.origin, "invite.owner")
    await signUp(outsider, server.origin, "invite.outsider")
    const opened = await createOrganization(owner, server.origin, "opened")
    const active = await createOrganization(owner, server.origin, "active")
    const outsiderActive = await createOrganization(
      outsider,
      server.origin,
      "outsider-active"
    )
    const before = await readSession(owner)
    const outsiderBefore = await readSession(outsider)
    expect(before).toMatchObject({
      session: { activeOrganizationId: active.id }
    })
    expect(outsiderBefore).toMatchObject({
      session: { activeOrganizationId: outsiderActive.id }
    })
    // Age both sessions past Better Auth's default refresh threshold.
    clock.mockReturnValue(Date.now() + 2 * 24 * 60 * 60 * 1000)

    const members = [
      {
        id: expect.any(String),
        name: "invite.owner",
        email: "invite.owner@example.test",
        role: "owner"
      }
    ]
    const empty = {
      viewerMembership: { id: expect.any(String), canLeave: false },
      organizationId: opened.id,
      members,
      invitations: [],
      canInvite: true
    }
    const path = people(opened.id)
    await expectJson(await owner(path), 200, empty)
    const email = "new.member@example.test"
    const posted = await owner(path, {
      origin: server.origin,
      body: { email: " New.Member@example.test " }
    })
    expectPrivate(posted, 200)
    expect(posted.headers.has("Location")).toBe(false)
    const created = (await posted.json()) as {
      invitation: { createdAt: string }
    }
    expect(created).toStrictEqual({
      organizationId: opened.id,
      invitation: {
        id: expect.any(String),
        email,
        role: "member",
        status: "pending",
        createdAt: expect.any(String)
      }
    })
    const { invitation } = created
    expect(new Date(invitation.createdAt).toISOString()).toBe(
      invitation.createdAt
    )

    for (const body of [{ email }, { email: "invite.owner@example.test" }]) {
      await expectJson(
        await owner(path, { origin: server.origin, body }),
        409,
        {
          code: "INVITATION_CONFLICT"
        }
      )
    }
    for (const body of [
      { email, role: "admin" },
      { email: "invalid" },
      { email: `${"a".repeat(250)}@example.test` }
    ]) {
      await expectJson(
        await owner(path, { origin: server.origin, body }),
        400,
        {
          code: "INVALID_INPUT"
        }
      )
    }
    await expectJson(
      await owner(path, {
        origin: server.origin,
        raw: " ".repeat(4096) + JSON.stringify({ email })
      }),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectJson(
      await owner(path, {
        origin: "https://other.example.test",
        body: { email }
      }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectJson(await owner(path, { body: { email } }), 403, {
      code: "FORBIDDEN"
    })
    await expectJson(await browser(server.origin)(path), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectJson(await outsider(path), 404, { code: "NOT_FOUND" })
    await expectJson(
      await outsider(path, { origin: server.origin, body: { email } }),
      404,
      { code: "NOT_FOUND" }
    )
    const deniedPage = await outsider(peoplePage(opened.slug))
    expectPrivate(deniedPage, 404)
    expect(await deniedPage.text()).toBe("")
    await expectJson(await owner(path), 200, {
      ...empty,
      invitations: [{ ...invitation, canResend: true }]
    })
    await expectJson(await owner(people(active.id)), 200, {
      ...empty,
      organizationId: active.id
    })
    expect(await readSession(owner)).toStrictEqual(before)
    expect(await readSession(outsider)).toStrictEqual(outsiderBefore)
  } finally {
    clock.mockRestore()
    await server.close()
  }
})

test("admits pagination only on scoped People GETs and leaves invitations and sessions unchanged", async () => {
  const server = await openServer({ membershipLimit: 1, invitationLimit: 2 })
  const clock = vi.spyOn(Date, "now")
  try {
    const { origin } = server
    const owner = browser(origin)
    const outsider = browser(origin)
    await signUp(owner, origin, "paging.owner")
    await signUp(outsider, origin, "paging.outsider")
    const opened = await createOrganization(owner, origin, "paging-opened")
    const active = await createOrganization(owner, origin, "paging-active")
    const path = people(opened.id)
    const post = await owner(path, {
      origin,
      body: { email: "pending@example.test" }
    })
    expectPrivate(post, 200)
    await post.body?.cancel()
    const legacy = await owner(path)
    expectPrivate(legacy, 200)
    const baseline = (await legacy.json()) as unknown
    const before = await readSession(owner)
    expect(before).toMatchObject({
      session: { activeOrganizationId: active.id }
    })

    // Exercise the read-only boundary even when the session would otherwise refresh.
    clock.mockReturnValue(Date.now() + 2 * 24 * 60 * 60 * 1000)
    const query = "?limit=20&offset=0&role=admin&sortDirection=desc"
    await expectJson(await owner(path + query), 200, {
      organizationId: opened.id,
      members: [],
      memberPage: { limit: 20, offset: 0, total: 0 },
      viewerMembership: { id: expect.any(String), canLeave: false },
      invitations: [
        {
          id: expect.any(String),
          createdAt: expect.any(String),
          email: "pending@example.test",
          role: "member",
          status: "pending",
          canResend: false
        }
      ],
      canInvite: true,
      capacity: { membershipFull: true, invitationLimitReached: false }
    })
    for (const invalid of [
      "limit=20",
      "offset=0",
      "limit=0&offset=0",
      "limit=101&offset=0",
      "limit=01&offset=0",
      "limit=1e1&offset=0",
      "limit=1.0&offset=0",
      "limit=1&offset=-1",
      "limit=1&offset=00",
      "limit=1&offset=+1",
      "limit=1&offset=9007199254740992",
      "limit=1&offset=%30",
      "limit=1&offset=%XX",
      "limit=1&offset=0&limit=1",
      "limit=1&offset=0&offset=0",
      "limit=1&offset=0&role=admin&role=member",
      "limit=1&offset=0&role=custom",
      "limit=1&offset=0&sortDirection=asc&sortDirection=desc",
      "limit=1&offset=0&sortDirection=DESC",
      "limit=1&offset=0&filterField=role",
      "limit=1&offset=0&organizationId=active",
      "limit=1&&offset=0",
      "limit=1&offset=0&"
    ]) {
      await expectJson(await owner(`${path}?${invalid}`), 400, {
        code: "INVALID_INPUT"
      })
    }
    await expectJson(
      await owner(path + query, { origin: "https://other.example.test" }),
      403,
      {
        code: "FORBIDDEN"
      }
    )
    await expectJson(await browser(origin)(path + query), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectJson(await outsider(path + query), 404, { code: "NOT_FOUND" })
    await expectJson(await owner(`${path}/extra${query}`), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(
      await owner(path + query, {
        origin,
        body: { email: "unused@example.test" }
      }),
      404,
      { code: "NOT_FOUND" }
    )
    clock.mockRestore()
    await expectJson(await owner(path), 200, baseline)
    expect(await readSession(owner)).toStrictEqual(before)
  } finally {
    clock.mockRestore()
    await server.close()
  }
})

test("reads every provider roster page as a member, but cannot invite using the active owner role", async () => {
  const database = new DatabaseSync(":memory:")
  try {
    const origin = "http://127.0.0.1:9191"
    const options = {
      database,
      baseURL: origin,
      secret: "synthetic-test-only-secret-people-fixture",
      emailAndPassword: { enabled: true },
      plugins: [organization({ membershipLimit: 100, invitationLimit: 0 })],
      logger: { disabled: true as const }
    }
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    const { api } = betterAuth(options)
    const signup = async (name: string) => {
      const { response, headers } = await api.signUpEmail({
        body: {
          name,
          email: `${name}@example.test`,
          password: fixture.password
        },
        returnHeaders: true
      })
      const cookie = headers
        .getSetCookie()
        .map((value) => value.split(";", 1)[0])
        .join("; ")
      return { headers: new Headers({ Cookie: cookie }), user: response.user }
    }
    const owner = await signup("roster-owner")
    const opened = await api.createOrganization({
      headers: owner.headers,
      body: { name: "Opened", slug: "opened" }
    })
    const member = await signup("roster-member")
    const active = await api.createOrganization({
      headers: member.headers,
      body: { name: "Active", slug: "active" }
    })
    const memberUsers = [member.user]
    for (const name of Array.makeBy(24, (index) => `roster-${index}`)) {
      memberUsers.push((await signup(name)).user)
    }
    const membership = await api.getActiveMember({ headers: owner.headers })
    const roster = [
      {
        id: membership.id,
        name: owner.user.name,
        email: owner.user.email,
        role: "owner"
      }
    ]
    for (const { id: userId, name, email } of memberUsers) {
      const added = await api.addMember({
        body: { organizationId: opened.id, userId, role: "member" }
      })
      roster.push({ id: added.id, name, email, role: "member" })
    }
    const byId = Array.sort(roster, Order.Struct({ id: Order.String }))
    // Choose a member late in ID order so role asc must change the first row.
    const maybeAdmin = Array.findLast(
      byId,
      (entry) => entry.role === "member" && entry.email !== member.user.email
    )
    if (Option.isNone(maybeAdmin)) {
      throw new Error("Expected a member to promote for the role sort test.")
    }
    const admin = maybeAdmin.value
    await api.updateMemberRole({
      headers: owner.headers,
      body: { organizationId: opened.id, memberId: admin.id, role: "admin" }
    })
    admin.role = "admin"

    const readProviderSession = (headers: Headers) =>
      api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true }
      })
    const handle = createFixtureOrganizationPeople({
      provider: api,
      readSession: readProviderSession
    })
    const call = (headers: Headers, email?: string) =>
      handle(
        new Request(
          `${origin}${people(opened.id)}`,
          email === undefined
            ? undefined
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email })
              }
        ),
        { exact: true, sameSite: true, sessionHeaders: headers }
      )
    const before = await readProviderSession(member.headers)
    expect(before).toMatchObject({
      session: { activeOrganizationId: active.id }
    })
    // A historical row distinguishes the persisted invite time from expiry or read time.
    const createdAt = "2024-02-03T04:05:06.789Z"
    const invitation = {
      id: "historical-invitation",
      email: "historical@example.test",
      role: "member",
      status: "accepted",
      createdAt
    }
    database
      .prepare(
        `INSERT INTO invitation (id, email, role, status, createdAt, expiresAt, organizationId, inviterId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invitation.id,
        invitation.email,
        invitation.role,
        invitation.status,
        createdAt,
        "2024-02-05T04:05:06.789Z",
        opened.id,
        owner.user.id
      )
    const expected = {
      organizationId: opened.id,
      viewerMembership: { id: roster[1]?.id, canLeave: true },
      members: byId,
      invitations: [],
      canInvite: false
    }
    await expectJson(await call(member.headers), 200, expected)
    await expectJson(await call(member.headers, "denied@example.test"), 403, {
      code: "FORBIDDEN"
    })
    const ownerBefore = await readProviderSession(owner.headers)
    await expectJson(await call(owner.headers, "denied@example.test"), 403, {
      code: "FORBIDDEN"
    })
    await expectJson(await call(owner.headers), 200, {
      ...expected,
      invitations: [invitation],
      viewerMembership: { id: membership.id, canLeave: false },
      canInvite: true
    })
    expect(await readProviderSession(owner.headers)).toStrictEqual(ownerBefore)
    const pagedHandle = createFixtureOrganizationPeople({
      provider: api,
      readSession: readProviderSession,
      capacityPolicy: { membershipLimit: roster.length }
    })
    const readPage = (sessionHeaders: Headers, query: string) =>
      pagedHandle(new Request(`${origin}${people(opened.id)}?${query}`), {
        exact: true,
        sameSite: true,
        sessionHeaders
      })
    const listMembers = vi.spyOn(api, "listMembers")
    try {
      await expectJson(await call(member.headers), 200, expected)
      expect(listMembers).toHaveBeenCalledTimes(2)
      for (const [callNumber, offset] of [
        [1, 0],
        [2, 25]
      ] as const) {
        expect(listMembers).toHaveBeenNthCalledWith(callNumber, {
          headers: member.headers,
          query: {
            organizationId: opened.id,
            limit: 25,
            offset,
            sortBy: "id",
            sortDirection: "asc"
          }
        })
      }
      listMembers.mockClear()
      await expectJson(
        await readPage(member.headers, "limit=20&offset=0"),
        200,
        {
          ...expected,
          members: expected.members.slice(0, 20),
          memberPage: { limit: 20, offset: 0, total: 26 }
        }
      )
      expect(listMembers).toHaveBeenNthCalledWith(1, {
        headers: member.headers,
        query: {
          organizationId: opened.id,
          limit: 20,
          offset: 0,
          sortBy: "id",
          sortDirection: "asc"
        }
      })
      await expectJson(
        await readPage(member.headers, "offset=25&limit=1"),
        200,
        {
          ...expected,
          members: expected.members.slice(25),
          memberPage: { limit: 1, offset: 25, total: 26 }
        }
      )
      await expectJson(
        await readPage(member.headers, "limit=100&offset=9007199254740991"),
        200,
        {
          ...expected,
          members: [],
          memberPage: { limit: 100, offset: Number.MAX_SAFE_INTEGER, total: 26 }
        }
      )
      expect(expected.members[0]?.id).not.toBe(admin.id)
      for (const [sortDirection, firstRole] of [
        ["asc", "admin"],
        ["desc", "owner"]
      ] as const) {
        listMembers.mockClear()
        await expectJson(
          await readPage(
            member.headers,
            `limit=1&offset=0&sortDirection=${sortDirection}`
          ),
          200,
          {
            ...expected,
            members: Array.filter(
              expected.members,
              ({ role }) => role === firstRole
            ),
            memberPage: { limit: 1, offset: 0, total: 26 }
          }
        )
        expect(listMembers).toHaveBeenNthCalledWith(1, {
          headers: member.headers,
          query: {
            organizationId: opened.id,
            limit: 1,
            offset: 0,
            sortBy: "role",
            sortDirection
          }
        })
      }
      listMembers.mockClear()
      await expectJson(
        await readPage(
          owner.headers,
          "limit=2&offset=1&role=member&sortDirection=desc"
        ),
        200,
        {
          ...expected,
          members: [
            expect.objectContaining({ role: "member" }),
            expect.objectContaining({ role: "member" })
          ],
          memberPage: { limit: 2, offset: 1, total: 24 },
          invitations: [invitation],
          viewerMembership: { id: membership.id, canLeave: false },
          canInvite: true,
          capacity: { membershipFull: true }
        }
      )
      expect(listMembers).toHaveBeenCalledTimes(4)
      expect(listMembers).toHaveBeenNthCalledWith(1, {
        headers: owner.headers,
        query: {
          organizationId: opened.id,
          limit: 2,
          offset: 1,
          sortBy: "role",
          sortDirection: "desc",
          filterField: "role",
          filterOperator: "eq",
          filterValue: "member"
        }
      })
      expect(listMembers).toHaveBeenNthCalledWith(2, {
        headers: owner.headers,
        query: {
          organizationId: opened.id,
          limit: 1,
          offset: 0,
          sortBy: "id",
          sortDirection: "asc"
        }
      })
      for (const role of ["owner", "admin"]) {
        await expectJson(
          await readPage(
            member.headers,
            `limit=1&offset=0&role=${role}&sortDirection=asc`
          ),
          200,
          {
            ...expected,
            members: Array.filter(
              expected.members,
              (entry) => entry.role === role
            ),
            memberPage: { limit: 1, offset: 0, total: 1 }
          }
        )
      }
      expect(await readProviderSession(owner.headers)).toStrictEqual(
        ownerBefore
      )
      listMembers.mockRejectedValueOnce(new Error("Fixture provider outage"))
      await expectJson(await call(member.headers), 503, { code: "UNAVAILABLE" })
    } finally {
      listMembers.mockRestore()
    }
    await expectJson(await call(member.headers), 200, expected)
    expect(await readProviderSession(member.headers)).toStrictEqual(before)

    const readOwnerHint = async () => {
      for (const response of [
        await call(owner.headers),
        await readPage(owner.headers, "limit=1&offset=0&role=member")
      ]) {
        expectPrivate(response, 200)
        expect(await response.json()).toMatchObject({
          viewerMembership: { id: membership.id, canLeave: true }
        })
      }
    }
    await api.updateMemberRole({
      headers: owner.headers,
      body: {
        organizationId: opened.id,
        memberId: admin.id,
        role: ["admin", "owner"]
      }
    })
    await readOwnerHint()
    await api.updateMemberRole({
      headers: owner.headers,
      body: {
        organizationId: opened.id,
        memberId: membership.id,
        role: ["admin", "owner"]
      }
    })
    await api.updateMemberRole({
      headers: owner.headers,
      body: { organizationId: opened.id, memberId: admin.id, role: "admin" }
    })
    for (const response of [
      await call(owner.headers),
      await readPage(owner.headers, "limit=1&offset=0")
    ]) {
      expectPrivate(response, 200)
      expect(await response.json()).toMatchObject({
        viewerMembership: { id: membership.id, canLeave: false }
      })
    }
  } finally {
    database.close()
  }
}, 15_000)

test.each([undefined, {}] as const)(
  "scopes duplicate invitations to the opened organization with policy %j",
  async (policy) => {
    const server = await openServer(policy)
    try {
      const owner = browser(server.origin)
      await signUp(owner, server.origin, "invite.scope")
      const opened = await createOrganization(owner, server.origin, "opened")
      const active = await createOrganization(owner, server.origin, "active")
      const before = await readSession(owner)
      const email = "scope.member@example.test"
      const post = (id: string) =>
        owner(people(id), { origin: server.origin, body: { email } })
      for (const target of [opened, active]) {
        const reply = await post(target.id)
        expectPrivate(reply, 200)
        expect(await reply.json()).toMatchObject({
          organizationId: target.id,
          invitation: { email, role: "member", status: "pending" }
        })
      }
      const snapshots = async () =>
        Promise.all(
          [opened, active].map(async (target) => {
            const response = await owner(people(target.id))
            expectPrivate(response, 200)
            return response.text()
          })
        )
      const unchanged = await snapshots()
      for (const snapshot of unchanged)
        expect(JSON.parse(snapshot)).not.toHaveProperty("capacity")
      await expectJson(await post(opened.id), 409, {
        code: "INVITATION_CONFLICT"
      })
      expect(await snapshots()).toStrictEqual(unchanged)
      expect(await readSession(owner)).toStrictEqual(before)
    } finally {
      await server.close()
    }
  }
)
