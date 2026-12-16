import { Predicate, Schema } from "effect"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createFixtureOrganizationMemberRemoval } from "../server/organization-member-removal.ts"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const remove = (organizationId: string, memberId: string) =>
  `${people(organizationId)}/remove-member/${memberId}`
const roleEditor = (organizationId: string, memberId: string) =>
  `${people(organizationId)}/member-roles/${memberId}`
const leave = (organizationId: string) =>
  `${settings}/lifecycle/${organizationId}/leave`
const inbox = `${settings}/user-invitations`
const decodeOrganization = Schema.decodeUnknownSync(
  Schema.Struct({ activeOrganizationId: Schema.String })
)
const decodeInvite = Schema.decodeUnknownSync(
  Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
)
const decodePeople = Schema.decodeUnknownSync(
  Schema.Struct({
    members: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        email: Schema.String,
        role: Schema.String
      })
    )
  })
)

function browser(origin: string) {
  let cookie = ""
  return async (path: string, body?: unknown, headers?: HeadersInit) => {
    const requestHeaders = new Headers(headers)
    if (cookie) requestHeaders.set("Cookie", cookie)
    if (body !== undefined) {
      if (!requestHeaders.has("Content-Type"))
        requestHeaders.set("Content-Type", "application/json")
      if (!requestHeaders.has("Origin")) requestHeaders.set("Origin", origin)
    }
    const response = await fetch(`${origin}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: requestHeaders,
      ...(body !== undefined && { body: JSON.stringify(body) }),
      redirect: "manual"
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length > 0)
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    return response
  }
}
type Browser = ReturnType<typeof browser>

async function privateJson(
  response: Response,
  status: number
): Promise<unknown> {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
  return response.json()
}

const expectJson = async (
  response: Response,
  status: number,
  data: unknown
) => {
  expect(await privateJson(response, status)).toStrictEqual(data)
}
const readPeople = async (call: Browser, organizationId: string) =>
  privateJson(await call(people(organizationId)), 200)
const members = async (call: Browser, organizationId: string) =>
  decodePeople(await readPeople(call, organizationId)).members

async function findMember(
  call: Browser,
  organizationId: string,
  email: string
) {
  const selected = (await members(call, organizationId)).find(
    (row) => row.email === email
  )
  if (!selected) throw new Error("Expected a synthetic organization member")
  return selected.id
}

async function selection(call: Browser, organizationId: string) {
  const response = await call("/api/auth/get-session?disableRefresh=true")
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    session: { activeOrganizationId: organizationId }
  })
}

const create = async (call: Browser, slug: string) =>
  decodeOrganization(
    await privateJson(
      await call(settings, { action: "create", name: slug, slug }),
      200
    )
  ).activeOrganizationId
const removed = (organizationId: string, memberId: string) => ({
  organizationId,
  memberId,
  action: "remove"
})

const providerMember = {
  id: "target",
  organizationId: "opened",
  userId: "other-user",
  role: "member"
}

test.each([
  ["missing response", null],
  ["missing member", { member: null }],
  ["wrong ID", { member: { ...providerMember, id: "wrong" } }],
  [
    "wrong organization",
    { member: { ...providerMember, organizationId: "wrong" } }
  ],
  ["wrong user", { member: { ...providerMember, userId: "wrong" } }],
  ["wrong role", { member: { ...providerMember, role: "admin" } }],
  ["matching receipt but member still present", { member: providerMember }]
] as const)("fails closed without retry on %s", async (_, receipt) => {
  const calls: unknown[] = []
  const headers = new Headers({ Cookie: "session=fixture" })
  const handle = createFixtureOrganizationMemberRemoval({
    readSession: () =>
      Promise.resolve({ session: { userId: "actor" }, user: { id: "actor" } }),
    serializeMembershipWrite: (organizationId, write) => {
      expect(organizationId).toBe("opened")
      return write()
    },
    provider: {
      hasPermission: ({ body }) => {
        calls.push(["permission", body])
        return Promise.resolve({ success: true })
      },
      getActiveMemberRole: () => Promise.resolve({ role: "admin" }),
      listMembers: ({ query }) => {
        calls.push(["read", query])
        return Promise.resolve({ members: [providerMember], total: 1 })
      },
      removeMember: (input) => {
        expect(input.headers).toBe(headers)
        calls.push(["remove", input.body])
        return Promise.resolve(receipt)
      }
    }
  })
  const request = new Request(`http://127.0.0.1${remove("opened", "target")}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  })
  await expectJson(
    await handle(request, {
      exact: true,
      sameSite: true,
      sessionHeaders: headers
    }),
    503,
    { code: "UNAVAILABLE" }
  )
  const read = [
    "read",
    {
      organizationId: "opened",
      limit: 1,
      filterField: "id",
      filterOperator: "eq",
      filterValue: "target"
    }
  ]
  expect(calls).toStrictEqual([
    [
      "permission",
      { organizationId: "opened", permissions: { member: ["delete"] } }
    ],
    read,
    ["remove", { organizationId: "opened", memberIdOrEmail: "target" }],
    ...(receipt?.member === providerMember ? [read] : [])
  ])
})
const update = async (
  call: Browser,
  organizationId: string,
  memberId: string,
  role: "owner" | "admin" | "member"
) =>
  expectJson(
    await call(roleEditor(organizationId, memberId), { roles: [role] }),
    200,
    { organizationId, memberId, roles: [role] }
  )

async function join(
  owner: Browser,
  recipient: Browser,
  organizationId: string,
  email: string
) {
  const { invitation } = decodeInvite(
    await privateJson(await owner(people(organizationId), { email }), 200)
  )
  await expectJson(
    await recipient(`${inbox}/accept`, { invitationId: invitation.id }),
    200,
    { action: "accept", invitationId: invitation.id }
  )
  return findMember(owner, organizationId, email)
}

async function post(call: Browser, path: string, data: unknown) {
  const response = await call(path, data)
  expect(response.status).toBe(200)
  await response.body?.cancel()
}

async function openServer() {
  let otp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  async function signup(call: Browser, username: string, verify = false) {
    const email = `${username}@example.test`
    await post(call, "/api/auth/sign-up/email", {
      username,
      name: username,
      email,
      password: fixture.password
    })
    if (verify) {
      await post(call, "/api/auth/email-otp/send-verification-otp", {
        email,
        type: "email-verification"
      })
      expect(otp).toBeTypeOf("string")
      await post(call, "/api/auth/email-otp/verify-email", { email, otp })
      otp = undefined
    }
    return email
  }
  return { ...server, signup, join, browser: () => browser(server.origin) }
}

test("removes exactly the addressed membership without switching either session or touching the same user’s other membership", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const recipient = server.browser()
    const ownerEmail = await server.signup(owner, "remove.owner")
    const email = await server.signup(recipient, "remove.member", true)
    const opened = await create(owner, "opened")
    const active = await create(owner, "active")
    const id = await server.join(owner, recipient, opened, email)
    const otherId = await server.join(owner, recipient, active, email)
    const memberActive = await create(recipient, "recipient-active")
    const ownerId = await findMember(owner, opened, ownerEmail)
    await update(owner, opened, id, "owner")
    const otherBefore = await readPeople(owner, active)
    const memberBefore = await readPeople(recipient, memberActive)
    const openedBefore = await readPeople(owner, opened)
    if (!Predicate.isObject(openedBefore))
      throw new TypeError("Missing opened roster")
    const ownerRow = {
      id: ownerId,
      name: "remove.owner",
      email: ownerEmail,
      role: "owner"
    }
    expect(openedBefore).toStrictEqual({
      organizationId: opened,
      canInvite: true,
      viewerMembership: { id: ownerId, canLeave: true },
      members: expect.arrayContaining([
        ownerRow,
        { id, name: "remove.member", email, role: "owner" }
      ]),
      invitations: [
        {
          id: expect.any(String),
          email,
          role: "member",
          status: "accepted",
          createdAt: expect.any(String),
          canResend: false
        }
      ]
    })
    expect(openedBefore).toHaveProperty("members.length", 2)
    const selectedOpened = await recipient(settings, {
      action: "switch",
      organizationId: opened
    })
    expect(selectedOpened.status).toBe(200)
    await selectedOpened.body?.cancel()
    await selection(recipient, opened)
    await expectJson(await owner(remove(opened, id)), 200, {
      organizationId: opened,
      memberId: id,
      canRemove: true
    })
    await expectJson(await owner(remove(opened, otherId), {}), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(await owner(remove(opened, "unknown"), {}), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(await owner(people(opened)), 200, openedBefore)
    await expectJson(
      await owner(remove(opened, id), {}),
      200,
      removed(opened, id)
    )
    expect(await readPeople(owner, opened)).toStrictEqual({
      ...openedBefore,
      viewerMembership: { id: ownerId, canLeave: false },
      members: [ownerRow]
    })
    await expectJson(await recipient(people(opened)), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(await owner(remove(opened, id), {}), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(await owner(people(active)), 200, otherBefore)
    await expectJson(await recipient(people(memberActive)), 200, memberBefore)
    await selection(owner, active)
    await selection(recipient, opened)
  } finally {
    await server.close()
  }
})

test("checks member:delete in the opened organization on every write, including after a prior grant", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const admin = server.browser()
    const target = server.browser()
    const guest = server.browser()
    const ownerEmail = await server.signup(owner, "permission.owner")
    const adminEmail = await server.signup(admin, "permission.admin", true)
    const targetEmail = await server.signup(target, "permission.target", true)
    const opened = await create(owner, "opened")
    const ownerActive = await create(owner, "owner-active")
    const ownerId = await findMember(owner, opened, ownerEmail)
    const adminId = await server.join(owner, admin, opened, adminEmail)
    const targetId = await server.join(owner, target, opened, targetEmail)
    const adminActive = await create(admin, "admin-active")
    const path = remove(opened, targetId)
    const snapshots = async () =>
      Promise.all([
        readPeople(owner, opened),
        readPeople(owner, ownerActive),
        readPeople(admin, adminActive)
      ])
    const before = await snapshots()
    await expectJson(await admin(path, {}), 403, { code: "FORBIDDEN" })
    await expectJson(await guest(path, {}), 401, { code: "UNAUTHENTICATED" })
    await expectJson(await owner(remove(opened, ownerId)), 200, {
      organizationId: opened,
      memberId: ownerId,
      canRemove: false
    })
    await expectJson(await owner(remove(opened, ownerId), {}), 403, {
      code: "USE_LEAVE"
    })
    await expectJson(await owner(leave(opened), {}), 403, { code: "FORBIDDEN" })
    await expectJson(await owner(path, { organizationId: ownerActive }), 400, {
      code: "INVALID_INPUT"
    })
    await expectJson(await owner(path, { memberIdOrEmail: targetEmail }), 400, {
      code: "INVALID_INPUT"
    })
    await expectJson(
      await owner(path, {}, { Origin: "http://127.0.0.1:1" }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectJson(await owner(`${path}?`, {}), 404, { code: "NOT_FOUND" })
    const raw = await owner("/api/auth/organization/remove-member", {
      organizationId: opened,
      memberIdOrEmail: targetId
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    expect(await snapshots()).toStrictEqual(before)
    await update(owner, opened, adminId, "admin")
    await expectJson(await admin(path), 200, {
      organizationId: opened,
      memberId: targetId,
      canRemove: true
    })
    const promoted = await snapshots()
    await expectJson(await admin(remove(opened, ownerId), {}), 403, {
      code: "FORBIDDEN"
    })
    await expectJson(await admin(remove(opened, adminId), {}), 403, {
      code: "USE_LEAVE"
    })
    expect(await snapshots()).toStrictEqual(promoted)
    await update(owner, opened, adminId, "member")
    await expectJson(await admin(path, {}), 403, { code: "FORBIDDEN" })
    expect(await snapshots()).toStrictEqual(before)
    await update(owner, opened, adminId, "admin")
    await expectJson(await admin(path, {}), 200, removed(opened, targetId))
    expect(await members(owner, opened)).toStrictEqual(
      expect.arrayContaining([
        { id: ownerId, email: ownerEmail, role: "owner" },
        { id: adminId, email: adminEmail, role: "admin" }
      ])
    )
    expect(await members(owner, opened)).toHaveLength(2)
    await selection(owner, ownerActive)
    await selection(admin, adminActive)
  } finally {
    await server.close()
  }
})

test.each(["demotion", "leave"] as const)(
  "serializes removal with %s so concurrent operations cannot remove both owners",
  async (operation) => {
    const server = await openServer()
    try {
      const owner = server.browser()
      const coowner = server.browser()
      const ownerEmail = await server.signup(owner, "race.owner")
      const coownerEmail = await server.signup(coowner, "race.coowner", true)
      const opened = await create(owner, "opened")
      const selected = await create(owner, "selected")
      const ownerId = await findMember(owner, opened, ownerEmail)
      const coownerId = await server.join(owner, coowner, opened, coownerEmail)
      const coownerActive = await create(coowner, "coowner-active")
      await update(owner, opened, coownerId, "owner")
      await expectJson(await owner(remove(opened, coownerId)), 200, {
        organizationId: opened,
        memberId: coownerId,
        canRemove: true
      })
      const [removal, competing] = await Promise.all([
        owner(remove(opened, coownerId), {}),
        operation === "demotion"
          ? owner(roleEditor(opened, ownerId), { roles: ["member"] })
          : owner(leave(opened), {})
      ])
      if (removal.ok) {
        await expectJson(removal, 200, removed(opened, coownerId))
        await expectJson(competing, 403, {
          code: operation === "demotion" ? "LAST_OWNER" : "FORBIDDEN"
        })
      } else if (operation === "demotion") {
        await expectJson(removal, 403, { code: "FORBIDDEN" })
        await expectJson(competing, 200, {
          organizationId: opened,
          memberId: ownerId,
          roles: ["member"]
        })
      } else {
        await expectJson(removal, 404, { code: "NOT_FOUND" })
        await expectJson(competing, 200, {
          action: "leave",
          organizationId: opened
        })
      }
      const remaining = await members(removal.ok ? owner : coowner, opened)
      const coownerRow = { id: coownerId, email: coownerEmail, role: "owner" }
      const afterCompetingWrite =
        operation === "demotion"
          ? [{ id: ownerId, email: ownerEmail, role: "member" }, coownerRow]
          : [coownerRow]
      const expected = removal.ok
        ? [{ id: ownerId, email: ownerEmail, role: "owner" }]
        : afterCompetingWrite
      expect(remaining).toHaveLength(expected.length)
      expect(remaining).toStrictEqual(expect.arrayContaining(expected))
      await selection(owner, selected)
      await selection(coowner, coownerActive)
    } finally {
      await server.close()
    }
  }
)

test("checks permission after a queued write, without reading or writing the target on denial", async () => {
  const { createInvitationDecisionQueue } =
    await import("../server/organization-cancel-invitation.ts")
  const queue = createInvitationDecisionQueue()
  const gate = Promise.withResolvers<undefined>()
  const enqueued = Promise.withResolvers<undefined>()
  const events: string[] = []
  let allowed = true
  const preceding = queue("opened", async () => {
    await gate.promise
    allowed = false
  })
  const handle = createFixtureOrganizationMemberRemoval({
    readSession: () =>
      Promise.resolve({
        session: { userId: "actor" },
        user: { id: "actor" }
      }),
    serializeMembershipWrite: (id, work) => {
      expect(id).toBe("opened")
      const result = queue(id, work)
      enqueued.resolve(undefined)
      return result
    },
    provider: {
      hasPermission: ({ body }) => {
        expect(body).toStrictEqual({
          organizationId: "opened",
          permissions: { member: ["delete"] }
        })
        events.push("permission")
        return Promise.resolve({ success: allowed })
      },
      getActiveMemberRole: () =>
        Promise.reject(new Error("Unexpected actor role read")),
      listMembers: () => {
        events.push("read")
        return Promise.resolve({ members: [providerMember], total: 1 })
      },
      removeMember: () => {
        events.push("remove")
        return Promise.resolve({ member: providerMember })
      }
    }
  })
  const response = handle(
    new Request(`http://127.0.0.1${remove("opened", "target")}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }),
    {
      exact: true,
      sameSite: true,
      sessionHeaders: new Headers({ Cookie: "session=fixture" })
    }
  )
  await Promise.race([
    enqueued.promise,
    response.then(() => {
      throw new Error("Write did not join queue")
    })
  ])
  const beforeRelease = [...events]
  gate.resolve(undefined)
  await preceding
  expect(beforeRelease).toStrictEqual([])
  await expectJson(await response, 403, { code: "FORBIDDEN" })
  expect(events).toStrictEqual(["permission"])
})

test("fails closed when the provider window shows no other owner", async () => {
  const target = { ...providerMember, role: "owner" }
  let writes = 0
  const handle = createFixtureOrganizationMemberRemoval({
    readSession: () =>
      Promise.resolve({
        session: { userId: "actor" },
        user: { id: "actor" }
      }),
    serializeMembershipWrite: (_, write) => write(),
    provider: {
      hasPermission: () => Promise.resolve({ success: true }),
      getActiveMemberRole: () => Promise.resolve({ role: "owner" }),
      listMembers: ({ query }) =>
        Promise.resolve({
          members: [target],
          total: query.limit ? 1 : 101
        }),
      removeMember: () => {
        writes++
        return Promise.resolve({ member: target })
      }
    }
  })
  const url = `http://127.0.0.1${remove("opened", "target")}`
  const checks = {
    exact: true,
    sameSite: true,
    sessionHeaders: new Headers({ Cookie: "session=fixture" })
  }
  await expectJson(await handle(new Request(url), checks), 200, {
    organizationId: "opened",
    memberId: "target",
    canRemove: false
  })
  await expectJson(
    await handle(
      new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      }),
      checks
    ),
    403,
    { code: "LAST_OWNER" }
  )
  expect(writes).toBe(0)
})
