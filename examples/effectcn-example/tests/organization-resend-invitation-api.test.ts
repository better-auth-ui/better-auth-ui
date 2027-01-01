import { DatabaseSync } from "node:sqlite"
import { Effect, Schema } from "effect"
import { OrganizationPeopleSnapshotSchema } from "../src/components/auth/organization/people-commands.ts"
import { expect, test, vi } from "vitest"
import {
  ResendOrganizationInvitation,
  ResendResult
} from "../src/components/auth/organization/resend-invitation-commands.ts"
import { invitationResendLive } from "../src/components/auth/organization/resend-invitation-live.ts"
import { createInvitationDecisionQueue } from "../server/organization-cancel-invitation.ts"
import {
  createFixtureOrganizationResendInvitation,
  prepareInvitationRenewal,
  prepareResendAvailability
} from "../server/organization-resend-invitation.ts"
import { fixture, startExample } from "../server/example.ts"

test("renews only the opened pending invitation at capacity without claiming mail", async () => {
  const server = await startExample({
    database: "fixture",
    port: 0,
    enableOrganizationSettings: true,
    organizationCapacityPolicy: { invitationLimit: 1 }
  })
  try {
    let cookie = ""
    const call = async (path: string, body?: unknown) => {
      const response = await fetch(server.origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          cookie,
          origin: server.origin,
          "content-type": "application/json"
        },
        ...(body !== undefined && { body: JSON.stringify(body) })
      })
      const cookies = response.headers.getSetCookie()
      if (cookies.length > 0)
        cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
      return { status: response.status, body: await response.json() }
    }
    expect(
      (
        await call("/api/auth/sign-in/email", {
          email: fixture.email,
          password: fixture.password
        })
      ).status
    ).toBe(200)
    const readOrganization = Schema.decodeUnknownSync(
      Schema.Struct({ activeOrganizationId: Schema.String })
    )
    const readInvitation = Schema.decodeUnknownSync(
      Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
    )
    const settings = "/api/auth/organization-settings"
    const open = async (name: string) => {
      const result = await call(settings, {
        action: "create",
        name,
        slug: name
      })
      expect(result.status).toBe(200)
      return readOrganization(result.body).activeOrganizationId
    }
    const id = await open("opened")
    const other = await open("other")
    const people = (org: string) => `${settings}/people/${org}`
    const invite = await call(people(id), { email: "pending@example.test" })
    expect(invite.status).toBe(200)
    const invitationId = readInvitation(invite.body).invitation.id
    expect(
      (await call(people(other), { email: "pending@example.test" })).status
    ).toBe(200)
    const before = await call(people(id))
    expect(before.body).toMatchObject({
      invitations: [{ id: invitationId, canResend: true }],
      capacity: { invitationLimitReached: true }
    })
    expect(
      (await call(`${people(id)}?limit=1&offset=0&role=admin`)).body
    ).toMatchObject({
      members: [],
      viewerMembership: { canLeave: false },
      invitations: [{ id: invitationId, canResend: true }]
    })
    const decode = Schema.decodeUnknownSync(OrganizationPeopleSnapshotSchema)
    const current = decode(before.body)
    expect(current.invitations[0]?.canResend).toBe(true)
    const legacy = {
      id: invitationId,
      role: "member",
      email: "pending@example.test",
      createdAt: "2024-01-01T00:00:00Z",
      status: "pending"
    }
    expect(
      decode({ ...current, invitations: [legacy] }).invitations
    ).toStrictEqual([legacy])
    expect(() =>
      decode({ ...current, invitations: [{ ...legacy, canResend: "true" }] })
    ).toThrow(/canResend/u)
    const otherBefore = await call(people(other))
    const resend = (org: string) =>
      call(`${people(org)}/resend-invitation`, { invitationId })
    expect(await resend(other)).toStrictEqual({
      status: 404,
      body: { code: "NOT_FOUND" }
    })
    expect(await resend(id)).toStrictEqual({
      status: 200,
      body: {
        action: "resend",
        organizationId: id,
        invitationId,
        delivery: "not-confirmed"
      }
    })
    expect(await call(people(id))).toStrictEqual(before)
    expect(await call(people(other))).toStrictEqual(otherBefore)
    expect(
      (await call(`${people(id)}/cancel-invitation`, { invitationId })).status
    ).toBe(200)
    const canceled = await call(people(id))
    expect(canceled.body).toMatchObject({
      invitations: [{ id: invitationId, canResend: false }]
    })
    expect(await resend(id)).toStrictEqual({
      status: 409,
      body: { code: "INVITATION_UNAVAILABLE" }
    })
    expect(await call(people(id))).toStrictEqual(canceled)
  } finally {
    await server.close()
  }
})

test("optional transport sends one request and trusts only a matching scoped renewal receipt", async () => {
  const target = { organizationId: "org", invitationId: "pending" }
  const receipt = {
    action: "resend",
    ...target,
    delivery: "not-confirmed"
  } as const
  const send = ResendOrganizationInvitation.make(target).effect
  const run = (installed: boolean) =>
    Effect.runPromise(
      installed ? Effect.provide(send, invitationResendLive()) : send
    )
  const dispatch = vi.fn<typeof fetch>()
  vi.stubGlobal("fetch", dispatch)
  try {
    expect(await run(false)).toStrictEqual(ResendResult.Unavailable())
    expect(dispatch).not.toHaveBeenCalled()
    dispatch.mockResolvedValueOnce(
      Response.json({ ...receipt, invitationId: "other" })
    )
    expect(await run(true)).toStrictEqual(ResendResult.Unavailable())
    dispatch.mockResolvedValueOnce(
      Response.json({ ...receipt, delivery: "queued" })
    )
    expect(await run(true)).toStrictEqual(ResendResult.Unavailable())
    dispatch.mockResolvedValueOnce(Response.json(receipt))
    expect(await run(true)).toStrictEqual(ResendResult.Confirmed({ receipt }))
    expect(dispatch).toHaveBeenCalledTimes(3)
    for (const [url, init] of dispatch.mock.calls) {
      expect(url).toBe(
        "/api/auth/organization-settings/people/org/resend-invitation"
      )
      expect(init).toMatchObject({
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        body: JSON.stringify({ invitationId: "pending" })
      })
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

test("checks persisted roles and exact expiry, and confirms delivery only from the application", async () => {
  const db = new DatabaseSync(":memory:")
  try {
    db.exec(`CREATE TABLE invitation (id TEXT PRIMARY KEY, organizationId TEXT, role TEXT, email TEXT, status TEXT, expiresAt TEXT);
      CREATE TABLE member (userId TEXT, organizationId TEXT, role TEXT);
      CREATE TABLE user (id TEXT, email TEXT);
      INSERT INTO member VALUES ('actor','org','admin');`)
    const insert = db.prepare(
      "INSERT INTO invitation VALUES (?, 'org', ?, 'pending@example.test', 'pending', ?)"
    )
    const soon = new Date(Date.now() + 60_000).toISOString()
    insert.run("protected", "member,owner", soon)
    insert.run("expired", "member", new Date(0).toISOString())
    insert.run("pending", "member", soon)
    insert.run("multi", "member,admin", soon)
    const snapshot = () =>
      db.prepare("SELECT * FROM invitation ORDER BY id").all()
    const before = snapshot()
    const confirmDelivery = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValue(true)
    let allowed = true
    const decideInvitation = createInvitationDecisionQueue()
    const renew = prepareInvitationRenewal(db)
    const available = prepareResendAvailability(db)
    const handler = (allowMultipleRoles: boolean) =>
      createFixtureOrganizationResendInvitation({
        decideInvitation,
        allowMultipleRoles,
        renew,
        confirmDelivery,
        readSession: () =>
          Promise.resolve({
            user: { id: "actor" },
            session: { userId: "actor" }
          }),
        provider: {
          hasPermission: ({ body }) => {
            expect(body).toStrictEqual({
              organizationId: "org",
              permissions: { invitation: ["create"] }
            })
            return Promise.resolve({ success: allowed })
          }
        }
      })
    const call = async (invitationId: string, allowMultipleRoles = true) => {
      const response = await handler(allowMultipleRoles)(
        new Request(
          "http://localhost/api/auth/organization-settings/people/org/resend-invitation",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ invitationId })
          }
        ),
        {
          exact: true,
          sameSite: true,
          sessionHeaders: new Headers({ Cookie: "synthetic" })
        }
      )
      return { status: response.status, body: await response.json() }
    }
    expect.soft(available("org", "actor", false)).toEqual(new Set(["pending"]))
    expect(available("org", "actor", true)).toStrictEqual(
      new Set(["pending", "multi"])
    )
    expect
      .soft(await call("multi", false))
      .toEqual({ status: 403, body: { code: "FORBIDDEN" } })
    expect.soft(confirmDelivery).not.toHaveBeenCalled()
    expect(snapshot()).toStrictEqual(before)
    expect(await call("protected")).toStrictEqual({
      status: 403,
      body: { code: "FORBIDDEN" }
    })
    expect(await call("expired")).toStrictEqual({
      status: 409,
      body: { code: "INVITATION_UNAVAILABLE" }
    })
    allowed = false
    expect(await call("pending")).toStrictEqual({
      status: 403,
      body: { code: "FORBIDDEN" }
    })
    expect(snapshot()).toStrictEqual(before)
    expect(confirmDelivery).not.toHaveBeenCalled()
    allowed = true
    const receipt = {
      action: "resend",
      organizationId: "org",
      invitationId: "pending"
    }
    expect(await call("pending", false)).toStrictEqual({
      status: 200,
      body: { ...receipt, delivery: "confirmed" }
    })
    const after = snapshot()
    const expected = before.find((row) => row["id"] === "pending")
    if (!expected) throw new Error("Missing pending invitation")
    expected["expiresAt"] = expect.any(String)
    expect(after).toStrictEqual(before)
    expect(
      Date.parse(
        String(after.find((row) => row["id"] === "pending")?.["expiresAt"])
      )
    ).toBeGreaterThan(Date.parse(soon))
    confirmDelivery.mockRejectedValueOnce(new Error("not confirmed"))
    expect(await call("pending")).toStrictEqual({
      status: 200,
      body: { ...receipt, delivery: "not-confirmed" }
    })
    expect(confirmDelivery).toHaveBeenCalledTimes(2)
    const beforeMulti = snapshot()
    expect(await call("multi", true)).toStrictEqual({
      status: 200,
      body: { ...receipt, invitationId: "multi", delivery: "confirmed" }
    })
    const multi = beforeMulti.find((row) => row["id"] === "multi")
    if (!multi) throw new Error("Missing persisted multi-role invitation")
    multi["expiresAt"] = expect.any(String)
    expect(snapshot()).toStrictEqual(beforeMulti)
    expect(
      Date.parse(
        String(
          db
            .prepare("SELECT expiresAt FROM invitation WHERE id = 'multi'")
            .get()?.["expiresAt"]
        )
      )
    ).toBeGreaterThan(Date.parse(soon))
    db.exec(
      `INSERT INTO user VALUES ('recipient','pending@example.test'); INSERT INTO member VALUES ('recipient','org','member');`
    )
    const joined = snapshot()
    expect(await call("pending")).toStrictEqual({
      status: 409,
      body: { code: "INVITATION_UNAVAILABLE" }
    })
    expect(snapshot()).toStrictEqual(joined)
    expect(confirmDelivery).toHaveBeenCalledTimes(3)
  } finally {
    db.close()
  }
})
