import { Schema } from "effect"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { createFixtureOrganizationMemberRoleUpdate } from "../server/organization-member-role-update.ts"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const editor = (organizationId: string, memberId: string) =>
  `${people(organizationId)}/member-roles/${memberId}`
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
    if (cookies.length > 0) {
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    }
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

async function expectJson(response: Response, status: number, value: unknown) {
  expect(await privateJson(response, status)).toStrictEqual(value)
}

const snapshot = async (call: Browser, id: string) =>
  privateJson(await call(people(id)), 200)

async function findMemberId(
  call: Browser,
  organizationId: string,
  email: string
) {
  const member = decodePeople(
    await snapshot(call, organizationId)
  ).members.find((row) => row.email === email)
  if (!member) throw new Error("Synthetic member was not found")
  return member.id
}

const manage = async (call: Browser, slug: string) =>
  decodeOrganization(
    await privateJson(
      await call(settings, { action: "create", slug, name: slug }),
      200
    )
  ).activeOrganizationId

async function expectSelection(call: Browser, organizationId: string | null) {
  const response = await call("/api/auth/get-session?disableRefresh=true")
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    session: { activeOrganizationId: organizationId }
  })
}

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
    {
      invitationId: invitation.id,
      action: "accept"
    }
  )
  return findMemberId(owner, organizationId, email)
}

async function post(call: Browser, path: string, body: unknown) {
  const response = await call(path, body)
  expect(response.status).toBe(200)
  await response.body?.cancel()
}

async function openServer(allowMultipleRoles = false) {
  let otp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    ...(allowMultipleRoles && { organizationAllowMultipleRoles: true }),
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  async function signup(call: Browser, name: string, verify = false) {
    const email = `${name}@example.test`
    await post(call, "/api/auth/sign-up/email", {
      name,
      username: name,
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

const receipt = (
  organizationId: string,
  memberId: string,
  roles: readonly string[]
) => ({ organizationId, memberId, roles })

const requested = {
  id: "target",
  userId: "target-user",
  organizationId: "opened",
  role: "member,admin"
}

test.each([
  null,
  { ...requested, id: "other" },
  { ...requested, userId: "other-user" },
  { ...requested, organizationId: "other" },
  { ...requested, role: "admin,member" }
])(
  "does not confirm or retry an unmatched provider receipt (%j)",
  async (result) => {
    const calls: unknown[] = []
    const headers = new Headers({ Cookie: "session=fixture" })
    const handle = createFixtureOrganizationMemberRoleUpdate({
      serializeMembershipWrite: (_organizationId, write) => write(),
      allowMultipleRoles: true,
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      provider: {
        hasPermission: (input) => {
          calls.push(["permission", input.body])
          return Promise.resolve({ success: true })
        },
        getActiveMemberRole: (input) => {
          calls.push(["actor", input.query])
          return Promise.resolve({ role: "owner" })
        },
        listMembers: (input) => {
          calls.push(["target", input.query])
          return Promise.resolve({
            members: [{ ...requested, role: "member" }],
            total: 1
          })
        },
        updateMemberRole: (input) => {
          calls.push(["write", input.body])
          expect(input.headers).toBe(headers)
          return Promise.resolve(result)
        }
      }
    })
    const response = await handle(
      new Request(`http://127.0.0.1${editor("opened", "target")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roles: ["member", "admin"] })
      }),
      { exact: true, sameSite: true, sessionHeaders: headers }
    )
    await expectJson(response, 503, { code: "UNAVAILABLE" })
    expect(calls).toStrictEqual([
      [
        "permission",
        { organizationId: "opened", permissions: { member: ["update"] } }
      ],
      ["actor", { organizationId: "opened" }],
      [
        "target",
        {
          organizationId: "opened",
          limit: 1,
          filterField: "id",
          filterOperator: "eq",
          filterValue: "target"
        }
      ],
      [
        "write",
        {
          organizationId: "opened",
          memberId: "target",
          role: ["member", "admin"]
        }
      ]
    ])
  }
)

test("edits the opened membership without switching either session and reauthorizes every write", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const target = server.browser()
    const peer = server.browser()
    const guest = server.browser()
    const ownerEmail = await server.signup(owner, "role.owner")
    const targetEmail = await server.signup(target, "role.target", true)
    const peerEmail = await server.signup(peer, "role.peer", true)
    const opened = await manage(owner, "role-opened")
    const ownerActive = await manage(owner, "owner-active")
    const openedOwner = await findMemberId(owner, opened, ownerEmail)
    const otherOwner = await findMemberId(owner, ownerActive, ownerEmail)
    const changed = await server.join(owner, target, opened, targetEmail)
    const kept = await server.join(owner, peer, opened, peerEmail)
    const targetActive = await manage(target, "target-active")
    const path = editor(opened, changed)
    const openedBefore = await snapshot(owner, opened)
    const otherBefore = await snapshot(owner, ownerActive)
    await expectJson(await owner(path), 200, {
      ...receipt(opened, changed, ["member"]),
      assignableRoles: ["owner", "admin", "member"],
      ownerRequired: false,
      allowMultipleRoles: false
    })
    await expectJson(await target(path, { roles: ["admin"] }), 403, {
      code: "FORBIDDEN"
    })
    await expectJson(await guest(path, { roles: ["admin"] }), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectJson(
      await owner(editor(opened, otherOwner), { roles: ["admin"] }),
      404,
      { code: "NOT_FOUND" }
    )
    await expectJson(
      await owner(editor(opened, "unknown"), { roles: ["admin"] }),
      404,
      { code: "NOT_FOUND" }
    )
    await expectJson(await owner(people(opened)), 200, openedBefore)
    await expectJson(await owner(people(ownerActive)), 200, otherBefore)
    await expectJson(
      await owner(path, { roles: ["admin"] }),
      200,
      receipt(opened, changed, ["admin"])
    )
    await expectJson(await target(editor(opened, kept)), 200, {
      ...receipt(opened, kept, ["member"]),
      assignableRoles: ["admin", "member"],
      ownerRequired: false,
      allowMultipleRoles: false
    })
    const openedAfter = await snapshot(owner, opened)
    expect(decodePeople(openedAfter).members).toContainEqual({
      id: changed,
      email: targetEmail,
      role: "admin"
    })
    await expectJson(
      await target(editor(opened, openedOwner), { roles: ["member"] }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectJson(
      await target(editor(opened, kept), { roles: ["owner"] }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectJson(await owner(people(opened)), 200, openedAfter)
    await expectJson(
      await target(editor(opened, kept), { roles: ["admin"] }),
      200,
      receipt(opened, kept, ["admin"])
    )
    await expectJson(
      await owner(path, { roles: ["member"] }),
      200,
      receipt(opened, changed, ["member"])
    )
    await expectJson(
      await target(editor(opened, kept), { roles: ["member"] }),
      403,
      { code: "FORBIDDEN" }
    )
    expect(decodePeople(await snapshot(owner, opened)).members).toStrictEqual(
      expect.arrayContaining([
        { id: openedOwner, email: ownerEmail, role: "owner" },
        { id: kept, email: peerEmail, role: "admin" },
        { id: changed, email: targetEmail, role: "member" }
      ])
    )
    await expectJson(await owner(people(ownerActive)), 200, otherBefore)
    await expectSelection(owner, ownerActive)
    await expectSelection(target, targetActive)
  } finally {
    await server.close()
  }
})

test("rejects invalid role lists, request identities, raw provider routes, and cross-origin intent", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const outsider = server.browser()
    const email = await server.signup(owner, "invalid.owner")
    await server.signup(outsider, "invalid.outside")
    const opened = await manage(owner, "opened")
    const other = await manage(owner, "selected")
    const id = await findMemberId(owner, opened, email)
    const path = editor(opened, id)
    const before = await snapshot(owner, opened)
    const otherBefore = await snapshot(owner, other)
    for (const roles of [
      [],
      ["owner", "admin"],
      ["owner", "owner"],
      ["unknown"],
      ["Owner"],
      ["owner,admin"],
      [" owner"],
      "owner"
    ]) {
      await expectJson(await owner(path, { roles }), 400, {
        code: "INVALID_INPUT"
      })
    }
    for (const body of [
      null,
      [],
      {},
      { roles: ["owner"], organizationId: other },
      { roles: ["owner"], memberId: id }
    ]) {
      await expectJson(await owner(path, body), 400, { code: "INVALID_INPUT" })
    }
    await expectJson(await owner(`${path}?`, { roles: ["admin"] }), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(
      await owner(path, { roles: ["admin"] }, { Origin: "http://127.0.0.1:1" }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectJson(
      await owner(path, { roles: ["admin"] }, { "Content-Type": "text/plain" }),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectJson(await outsider(path, { roles: ["admin"] }), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(await outsider(path), 404, { code: "NOT_FOUND" })
    const raw = await owner("/api/auth/organization/update-member-role", {
      organizationId: opened,
      memberId: id,
      role: "member"
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectJson(await owner(people(opened)), 200, before)
    await expectJson(await owner(people(other)), 200, otherBefore)
    await expectSelection(owner, other)
  } finally {
    await server.close()
  }
})

test("checks the last owner in the opened organization and preserves ordered static roles when enabled", async () => {
  const server = await openServer(true)
  try {
    const owner = server.browser()
    const email = await server.signup(owner, "multi.owner")
    const opened = await manage(owner, "opened")
    const other = await manage(owner, "selected")
    const id = await findMemberId(owner, opened, email)
    const path = editor(opened, id)
    await expectJson(await owner(path), 200, {
      ...receipt(opened, id, ["owner"]),
      assignableRoles: ["owner", "admin", "member"],
      ownerRequired: true,
      allowMultipleRoles: true
    })
    const before = await snapshot(owner, opened)
    await expectJson(await owner(path, { roles: ["admin", "member"] }), 403, {
      code: "LAST_OWNER"
    })
    await expectJson(await owner(people(opened)), 200, before)
    await expectJson(
      await owner(path, { roles: ["member", "owner", "admin"] }),
      200,
      receipt(opened, id, ["member", "owner", "admin"])
    )
    expect(decodePeople(await snapshot(owner, opened)).members).toStrictEqual([
      { id, email, role: "member,owner,admin" }
    ])
    const compound = await snapshot(owner, opened)
    await expectJson(await owner(path, { roles: ["member"] }), 403, {
      code: "LAST_OWNER"
    })
    await expectJson(await owner(people(opened)), 200, compound)
    await expectSelection(owner, other)
  } finally {
    await server.close()
  }
})

test("ordinary leave still clears only the selected membership and preserves the sole owner", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const member = server.browser()
    const ownerEmail = await server.signup(owner, "leave.owner")
    const memberEmail = await server.signup(member, "leave.member", true)
    const opened = await manage(owner, "opened")
    const ownerId = await findMemberId(owner, opened, ownerEmail)
    await server.join(owner, member, opened, memberEmail)
    const selected = await manage(member, "selected")
    const selectedBefore = await snapshot(member, selected)
    const switched = await member(settings, {
      action: "switch",
      organizationId: opened
    })
    expect(switched.status).toBe(200)
    await switched.body?.cancel()
    const path = `${settings}/lifecycle/${opened}/leave`
    await expectJson(await owner(path, {}), 403, { code: "FORBIDDEN" })
    await expectJson(await member(path, {}), 200, {
      action: "leave",
      organizationId: opened
    })
    expect(decodePeople(await snapshot(owner, opened)).members).toStrictEqual([
      { id: ownerId, email: ownerEmail, role: "owner" }
    ])
    await expectJson(await member(people(selected)), 200, selectedBefore)
    await expectSelection(member, null)
    await expectSelection(owner, opened)
  } finally {
    await server.close()
  }
})

test.each(["role update", "leave"] as const)(
  "concurrent demotion and %s cannot remove both owners",
  async (operation) => {
    const server = await openServer()
    try {
      const owner = server.browser()
      const coOwner = server.browser()
      const ownerEmail = await server.signup(owner, "race.owner")
      const coOwnerEmail = await server.signup(coOwner, "race.coowner", true)
      const opened = await manage(owner, "opened")
      const ownerActive = await manage(owner, "owner-active")
      const ownerId = await findMemberId(owner, opened, ownerEmail)
      const coOwnerId = await server.join(owner, coOwner, opened, coOwnerEmail)
      const coOwnerActive = await manage(coOwner, "coowner-active")
      await expectJson(
        await owner(editor(opened, coOwnerId), { roles: ["owner"] }),
        200,
        receipt(opened, coOwnerId, ["owner"])
      )
      const [demotion, competing] = await Promise.all([
        owner(editor(opened, ownerId), { roles: ["member"] }),
        operation === "leave"
          ? coOwner(`${settings}/lifecycle/${opened}/leave`, {})
          : coOwner(editor(opened, coOwnerId), { roles: ["member"] })
      ])
      if (demotion.ok) {
        await expectJson(demotion, 200, receipt(opened, ownerId, ["member"]))
        await expectJson(competing, 403, {
          code: operation === "leave" ? "FORBIDDEN" : "LAST_OWNER"
        })
      } else {
        await expectJson(demotion, 403, { code: "LAST_OWNER" })
        await expectJson(
          competing,
          200,
          operation === "leave"
            ? { organizationId: opened, action: "leave" }
            : receipt(opened, coOwnerId, ["member"])
        )
      }
      const reader = demotion.ok ? coOwner : owner
      const members = decodePeople(await snapshot(reader, opened)).members
      expect(members.filter(({ role }) => role === "owner")).toStrictEqual([
        demotion.ok
          ? { id: coOwnerId, email: coOwnerEmail, role: "owner" }
          : { id: ownerId, email: ownerEmail, role: "owner" }
      ])
      expect(members).toHaveLength(
        !demotion.ok && operation === "leave" ? 1 : 2
      )
      await expectSelection(owner, ownerActive)
      await expectSelection(coOwner, coOwnerActive)
    } finally {
      await server.close()
    }
  }
)

const unexpected = () =>
  Promise.reject(
    new Error("Denied edit reached the provider's member operations")
  )

test("checks current permission inside the membership write queue", async () => {
  let allowed = true
  const handle = createFixtureOrganizationMemberRoleUpdate({
    allowMultipleRoles: false,
    readSession: () =>
      Promise.resolve({ session: { userId: "actor" }, user: { id: "actor" } }),
    serializeMembershipWrite: (organizationId, write) => {
      expect(organizationId).toBe("opened")
      allowed = false
      return write()
    },
    provider: {
      hasPermission: ({ body }) => {
        expect(body).toStrictEqual({
          organizationId: "opened",
          permissions: { member: ["update"] }
        })
        return Promise.resolve({ success: allowed })
      },
      getActiveMemberRole: unexpected,
      listMembers: unexpected,
      updateMemberRole: unexpected
    }
  })
  await expectJson(
    await handle(
      new Request(`http://127.0.0.1${editor("opened", "target")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roles: ["member"] })
      }),
      {
        exact: true,
        sameSite: true,
        sessionHeaders: new Headers({ Cookie: "session=fixture" })
      }
    ),
    403,
    { code: "FORBIDDEN" }
  )
})
