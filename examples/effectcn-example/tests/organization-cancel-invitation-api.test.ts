import { Schema } from "effect"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import {
  createFixtureOrganizationCancelInvitation,
  createInvitationDecisionQueue
} from "../server/organization-cancel-invitation.ts"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const cancelPath = (id: string) => `${people(id)}/cancel-invitation`
const inbox = `${settings}/user-invitations`
const sessionPath = "/api/auth/get-session?disableRefresh=true"
const readId = Schema.decodeUnknownSync(
  Schema.Struct({ activeOrganizationId: Schema.String })
)
const readInvite = Schema.decodeUnknownSync(
  Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
)

function browser(origin: string) {
  let cookie = ""
  return async (path: string, body?: unknown, headers?: HeadersInit) => {
    const requestHeaders = new Headers(headers)
    if (cookie) requestHeaders.set("Cookie", cookie)
    if (body !== undefined) {
      if (!requestHeaders.has("Content-Type")) {
        requestHeaders.set("Content-Type", "application/json")
      }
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

async function active(call: Browser, organizationId: string | null) {
  const response = await call(sessionPath)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    session: { activeOrganizationId: organizationId }
  })
}

async function arrive(call: Browser, path: string, body: unknown) {
  const response = await call(path, body)
  expect(response.status).toBe(200)
  await response.body?.cancel()
}

async function openServer() {
  let otp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationCapacityPolicy: { invitationLimit: 1 },
    captureVerificationOtp: (code) => {
      otp = code
    }
  })
  async function signup(call: Browser, username: string, verify = false) {
    const email = `${username}@example.test`
    await arrive(call, "/api/auth/sign-up/email", {
      username,
      name: username,
      email,
      password: fixture.password
    })
    if (verify) {
      await arrive(call, "/api/auth/email-otp/send-verification-otp", {
        email,
        type: "email-verification"
      })
      expect(otp).toBeTypeOf("string")
      await arrive(call, "/api/auth/email-otp/verify-email", { email, otp })
      otp = undefined
    }
    return email
  }
  return { ...server, signup, browser: () => browser(server.origin) }
}

async function create(call: Browser, name: string) {
  const response = await call(settings, { action: "create", slug: name, name })
  return readId(await privateJson(response, 200)).activeOrganizationId
}

async function invite(call: Browser, organizationId: string, email: string) {
  return readInvite(
    await privateJson(await call(people(organizationId), { email }), 200)
  ).invitation.id
}

test("cancels only the scoped pending invitation, updates sender capacity, and prevents recipient acceptance", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const recipient = server.browser()
    await server.signup(owner, "cancel.owner")
    const email = await server.signup(recipient, "cancel.recipient", true)
    const opened = await create(owner, "opened")
    const selected = await create(owner, "selected")
    const recipientSelected = await create(recipient, "recipient-selected")
    const invitationId = await invite(owner, opened, email)
    const untouchedId = await invite(owner, selected, email)
    const inboxBefore = await privateJson(await recipient(inbox), 200)
    expect(inboxBefore).toStrictEqual({
      invitations: expect.arrayContaining([
        expect.objectContaining({ id: invitationId }),
        expect.objectContaining({ id: untouchedId })
      ])
    })
    const storedBefore = await privateJson(await owner(people(opened)), 200)
    const selectedBefore = await privateJson(await owner(people(selected)), 200)
    expect(storedBefore).toMatchObject({
      invitations: [{ id: invitationId, status: "pending" }],
      capacity: { invitationLimitReached: true }
    })
    const path = cancelPath(opened)
    await expectJson(await owner(path), 200, {
      organizationId: opened,
      canCancel: true
    })
    await expectJson(await owner(path, { invitationId }), 200, {
      action: "cancel",
      organizationId: opened,
      invitationId
    })
    const storedAfter = await privateJson(await owner(people(opened)), 200)
    expect(storedAfter).toMatchObject({
      members: [{ role: "owner" }],
      invitations: [
        { id: invitationId, email, role: "member", status: "canceled" }
      ],
      capacity: { invitationLimitReached: false }
    })
    await expectJson(await owner(path, { invitationId }), 409, {
      code: "INVITATION_UNAVAILABLE"
    })
    await expectJson(await owner(people(opened)), 200, storedAfter)
    await expectJson(await owner(people(selected)), 200, selectedBefore)
    const recipientAfter = await privateJson(await recipient(inbox), 200)
    expect(recipientAfter).toStrictEqual({
      invitations: [expect.objectContaining({ id: untouchedId })]
    })
    await expectJson(
      await recipient(`${inbox}/accept`, { invitationId }),
      404,
      { code: "NOT_FOUND" }
    )
    await expectJson(await recipient(inbox), 200, recipientAfter)
    await expectJson(await owner(people(opened)), 200, storedAfter)
    await expectJson(
      await recipient(`${inbox}/reject`, { invitationId: untouchedId }),
      200,
      { action: "reject", invitationId: untouchedId }
    )
    await expectJson(await recipient(inbox), 200, { invitations: [] })
    await expectJson(
      await owner(cancelPath(selected), { invitationId: untouchedId }),
      409,
      { code: "INVITATION_UNAVAILABLE" }
    )
    expect(await privateJson(await owner(people(selected)), 200)).toMatchObject(
      {
        invitations: [{ id: untouchedId, status: "rejected" }],
        capacity: { invitationLimitReached: false }
      }
    )
    await active(owner, selected)
    await active(recipient, recipientSelected)
  } finally {
    await server.close()
  }
})

test("refuses forged scope, nonmembers, and members with cancellation rights only in their active organization", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const member = server.browser()
    const outsider = server.browser()
    const guest = server.browser()
    await server.signup(owner, "denial.owner")
    const email = await server.signup(member, "denial.member", true)
    await server.signup(outsider, "denial.outsider")
    const opened = await create(owner, "opened")
    const selected = await create(owner, "selected")
    const membershipInvite = await invite(owner, opened, email)
    await expectJson(
      await member(`${inbox}/accept`, { invitationId: membershipInvite }),
      200,
      { action: "accept", invitationId: membershipInvite }
    )
    const memberActive = await create(member, "member-active")
    const invitationId = await invite(owner, opened, "pending@example.test")
    const otherId = await invite(owner, selected, "other@example.test")
    const path = cancelPath(opened)
    const openedBefore = await privateJson(await owner(people(opened)), 200)
    const selectedBefore = await privateJson(await owner(people(selected)), 200)
    await expectJson(await member(path), 200, {
      organizationId: opened,
      canCancel: false
    })
    for (const [call, status, code] of [
      [member, 403, "FORBIDDEN"],
      [outsider, 404, "NOT_FOUND"],
      [guest, 401, "UNAUTHENTICATED"]
    ] as const) {
      await expectJson(await call(path, { invitationId }), status, { code })
    }
    for (const id of [otherId, "unknown"]) {
      await expectJson(await owner(path, { invitationId: id }), 404, {
        code: "NOT_FOUND"
      })
    }
    await expectJson(
      await owner(path, { invitationId: membershipInvite }),
      409,
      { code: "INVITATION_UNAVAILABLE" }
    )
    await expectJson(await owner(`${path}?`, { invitationId }), 404, {
      code: "NOT_FOUND"
    })
    await expectJson(
      await owner(path, { invitationId }, { Origin: "http://127.0.0.1:1" }),
      403,
      { code: "FORBIDDEN" }
    )
    for (const body of [
      null,
      {},
      { invitationId: "a/b" },
      { invitationId, organizationId: selected }
    ]) {
      await expectJson(await owner(path, body), 400, { code: "INVALID_INPUT" })
    }
    const raw = await owner("/api/auth/organization/cancel-invitation", {
      invitationId
    })
    expect(raw.status).toBe(404)
    expect(await raw.text()).toBe("")
    await expectJson(await owner(people(opened)), 200, openedBefore)
    await expectJson(await owner(people(selected)), 200, selectedBefore)
    await active(owner, selected)
    await active(member, memberActive)
    await active(outsider, null)
  } finally {
    await server.close()
  }
})

test.each([
  null,
  { id: "other", organizationId: "opened", status: "canceled" },
  { id: "pending", organizationId: "other", status: "canceled" },
  { id: "pending", organizationId: "opened", status: "accepted" }
])(
  "never confirms or retries an unmatched provider receipt (%j)",
  async (receipt) => {
    const dispatched: string[] = []
    const handle = createFixtureOrganizationCancelInvitation({
      decideInvitation: createInvitationDecisionQueue(),
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      provider: {
        hasPermission: () => Promise.resolve({ success: true }),
        listInvitations: () =>
          Promise.resolve([
            { id: "pending", organizationId: "opened", status: "pending" }
          ]),
        cancelInvitation: ({ body }) => {
          dispatched.push(body.invitationId)
          return Promise.resolve(receipt)
        }
      }
    })
    const response = await handle(
      new Request(`http://127.0.0.1${cancelPath("opened")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId: "pending" })
      }),
      {
        exact: true,
        sameSite: true,
        sessionHeaders: new Headers({ Cookie: "session=fixture" })
      }
    )
    await expectJson(response, 503, { code: "UNAVAILABLE" })
    expect(dispatched).toStrictEqual(["pending"])
  }
)

test.each(["accept", "reject"] as const)(
  "concurrent sender cancel and recipient %s cannot both succeed",
  async (action) => {
    const server = await openServer()
    try {
      const owner = server.browser()
      const recipient = server.browser()
      await server.signup(owner, "race.owner")
      const email = await server.signup(recipient, "race.recipient", true)
      const opened = await create(owner, "opened")
      const selected = await create(owner, "selected")
      const invitationId = await invite(owner, opened, email)
      const [cancel, decide] = await Promise.all([
        owner(cancelPath(opened), { invitationId }),
        recipient(`${inbox}/${action}`, { invitationId })
      ])
      expect(cancel.ok ? [404, 409] : [200]).toContain(decide.status)
      if (cancel.ok) {
        await expectJson(cancel, 200, {
          action: "cancel",
          organizationId: opened,
          invitationId
        })
        await expectJson(decide, decide.status, {
          code: decide.status === 404 ? "NOT_FOUND" : "INVITATION_UNAVAILABLE"
        })
      } else {
        await expectJson(cancel, 409, { code: "INVITATION_UNAVAILABLE" })
        await expectJson(decide, 200, { action, invitationId })
      }
      const snapshot = await privateJson(await owner(people(opened)), 200)
      expect(snapshot).toMatchObject({
        invitations: [
          { id: invitationId, status: cancel.ok ? "canceled" : `${action}ed` }
        ],
        capacity: { invitationLimitReached: false }
      })
      const joined = !cancel.ok && action === "accept"
      const member = expect.objectContaining({ role: "member", email })
      expect(snapshot).toMatchObject({
        members: expect.arrayContaining([
          expect.objectContaining({ role: "owner" }),
          ...(joined ? [member] : [])
        ])
      })
      expect(snapshot).toHaveProperty("members.length", joined ? 2 : 1)
      await active(owner, selected)
    } finally {
      await server.close()
    }
  }
)

test("cancellation releases a real invitation slot", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    await server.signup(owner, "replacement.owner")
    const organizationId = await create(owner, "replacement")
    const path = people(organizationId)
    const invitationId = await invite(
      owner,
      organizationId,
      "first@example.test"
    )
    const replacement = { email: "next@example.test" }
    const before = await privateJson(await owner(path), 200)
    await expectJson(await owner(path, replacement), 409, {
      code: "INVITATION_LIMIT_REACHED"
    })
    await expectJson(await owner(path), 200, before)
    await expectJson(
      await owner(cancelPath(organizationId), { invitationId }),
      200,
      { action: "cancel", organizationId, invitationId }
    )
    const nextId = await invite(owner, organizationId, replacement.email)
    expect(nextId).not.toBe(invitationId)
    expect(await privateJson(await owner(path), 200)).toMatchObject({
      invitations: expect.arrayContaining([
        expect.objectContaining({ id: invitationId, status: "canceled" }),
        expect.objectContaining({ id: nextId, status: "pending" })
      ]),
      capacity: { invitationLimitReached: true }
    })
  } finally {
    await server.close()
  }
})
