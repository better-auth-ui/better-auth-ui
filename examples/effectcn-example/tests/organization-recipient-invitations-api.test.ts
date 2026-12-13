import { Clock, Effect, Schema } from "effect"
import { expect, test, vi } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const invitations = `${settings}/user-invitations`
const session = "/api/auth/get-session?disableRefresh=true"

type RequestOptions = {
  readonly body?: unknown
  readonly origin?: string | null
  readonly method?: string
  readonly site?: string
  readonly raw?: string
}

function browser(origin: string) {
  let cookie = ""
  return async (path: string, options: RequestOptions = {}) => {
    const body =
      options.raw ??
      (options.body === undefined ? undefined : JSON.stringify(options.body))
    const source = options.origin === undefined ? origin : options.origin
    const response = await fetch(`${origin}${path}`, {
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(source !== null && { Origin: source }),
        ...(options.site ? { "Sec-Fetch-Site": options.site } : {})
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

type Browser = ReturnType<typeof browser>

async function readPrivateJson(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
  try {
    return (await response.json()) as unknown
  } catch {
    throw new Error("Expected a private JSON response")
  }
}

const recipientResponseFields = new Set([
  "action",
  "code",
  "createdAt",
  "id",
  "invitationId",
  "invitations",
  "organizationName",
  "role"
])

function isProjected(value: unknown): boolean {
  if (globalThis.Array.isArray(value)) {
    return value.every((child) => isProjected(child))
  }
  if (!value || typeof value !== "object") {
    return typeof value === "string" && !value.includes("@")
  }
  return Object.entries(value).every(
    ([key, child]: [string, unknown]) =>
      recipientResponseFields.has(key) && isProjected(child)
  )
}

async function readRecipientJson(response: Response, status: number) {
  const payload = await readPrivateJson(response, status)
  expect(isProjected(payload)).toBe(true)
  return payload
}

async function expectCode(response: Response, status: number, code: string) {
  expect(await readRecipientJson(response, status)).toStrictEqual({ code })
}

async function signUp(call: Browser, username: string) {
  const email = `${username}@example.test`
  const response = await call("/api/auth/sign-up/email", {
    body: { username, name: username, email, password: fixture.password }
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
  return email
}

async function verify(
  call: Browser,
  { email, takeOtp }: { readonly email: string; readonly takeOtp: () => string }
) {
  try {
    const sent = await call("/api/auth/email-otp/send-verification-otp", {
      body: { email, type: "email-verification" }
    })
    const sendStatus = sent.status
    await sent.body?.cancel()
    if (sendStatus !== 200) throw new Error("Verification request rejected")

    const confirmed = await call("/api/auth/email-otp/verify-email", {
      body: { email, otp: takeOtp() }
    })
    const confirmStatus = confirmed.status
    await confirmed.body?.cancel()
    if (confirmStatus !== 200) throw new Error("Verification rejected")
  } catch {
    throw new Error("Private fixture verification failed")
  }
}

async function create(call: Browser, slug: string) {
  const result = (await readPrivateJson(
    await call(settings, { body: { action: "create", name: slug, slug } }),
    200
  )) as { readonly activeOrganizationId: string }
  return { id: result.activeOrganizationId, name: slug, slug }
}

async function invite(
  call: Browser,
  {
    organization,
    email
  }: {
    readonly organization: { readonly id: string; readonly name: string }
    readonly email: string
  }
) {
  const result = (await readPrivateJson(
    await call(`${settings}/people/${organization.id}`, { body: { email } }),
    200
  )) as {
    readonly invitation: { readonly id: string; readonly createdAt: string }
  }
  return {
    id: result.invitation.id,
    organizationName: organization.name,
    role: "member",
    createdAt: result.invitation.createdAt
  }
}

async function readSession(call: Browser) {
  const response = await call(session)
  expect(response.status).toBe(200)
  const data = (await response.json()) as {
    readonly session: {
      readonly activeOrganizationId?: string | null
      readonly expiresAt: string
      readonly updatedAt: string
    }
  }
  const { activeOrganizationId, expiresAt, updatedAt } = data.session
  return {
    activeOrganizationId: activeOrganizationId ?? null,
    expiresAt,
    updatedAt
  }
}

test("only a verified recipient lists and answers their invitations; only acceptance joins and activates", async () => {
  let capturedOtp: string | undefined
  const takeOtp = () => {
    const code = capturedOtp
    capturedOtp = undefined
    if (!code) throw new Error("Private fixture OTP was not delivered")
    return code
  }
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    captureVerificationOtp: (code) => {
      capturedOtp = code
    }
  })
  try {
    const owner = browser(server.origin)
    const recipient = browser(server.origin)
    const outsider = browser(server.origin)
    const guest = browser(server.origin)
    await signUp(owner, "recipient.owner")
    const email = await signUp(recipient, "recipient.target")
    const otherEmail = await signUp(outsider, "recipient.other")
    await verify(outsider, { email: otherEmail, takeOtp })
    const rejectedOrganization = await create(owner, "refused-organization")
    const acceptedOrganization = await create(owner, "accepted-organization")
    const baselineOrganization = await create(
      recipient,
      "retained-organization"
    )
    const rejected = await invite(owner, {
      organization: rejectedOrganization,
      email
    })
    const accepted = await invite(owner, {
      organization: acceptedOrganization,
      email
    })

    const actions = ["accept", "reject"] as const
    await expectCode(await guest(invitations), 401, "UNAUTHENTICATED")
    await expectCode(await recipient(invitations), 403, "EMAIL_NOT_VERIFIED")
    for (const action of actions) {
      const path = `${invitations}/${action}`
      const body = { invitationId: accepted.id }
      await expectCode(await guest(path, { body }), 401, "UNAUTHENTICATED")
      await expectCode(
        await recipient(path, { body }),
        403,
        "EMAIL_NOT_VERIFIED"
      )
      await expectCode(await outsider(path, { body }), 404, "NOT_FOUND")
    }
    expect(
      await readRecipientJson(await outsider(invitations), 200)
    ).toStrictEqual({
      invitations: []
    })

    await verify(recipient, { email, takeOtp })
    const initialSession = await readSession(recipient)
    expect(initialSession.activeOrganizationId).toBe(baselineOrganization.id)
    const initialSettings = await readPrivateJson(
      await recipient(settings),
      200
    )
    expect(initialSettings).toStrictEqual({
      organizations: [baselineOrganization],
      activeOrganizationId: baselineOrganization.id
    })

    const firstRead = await readRecipientJson(await recipient(invitations), 200)
    expect(firstRead).toStrictEqual({
      invitations: expect.arrayContaining([accepted, rejected])
    })
    expect((firstRead as { invitations: unknown[] }).invitations).toHaveLength(
      2
    )
    for (const row of [accepted, rejected]) {
      expect(new Date(row.createdAt).toISOString()).toBe(row.createdAt)
    }

    for (const action of actions) {
      const path = `${invitations}/${action}`
      for (const options of [
        { body: { invitationId: accepted.id }, origin: null },
        { body: { invitationId: accepted.id }, origin: "http://localhost:1" },
        { body: { invitationId: accepted.id }, site: "cross-site" }
      ]) {
        await expectCode(await recipient(path, options), 404, "NOT_FOUND")
      }
      for (const options of [
        { body: { invitationId: accepted.id, email } },
        { body: { invitationId: " " } },
        { body: {} },
        { raw: "{" }
      ]) {
        await expectCode(await recipient(path, options), 400, "INVALID_INPUT")
      }
      await expectCode(await recipient(path), 404, "NOT_FOUND")
      await expectCode(
        await recipient(path, { body: { invitationId: "unknown-invitation" } }),
        404,
        "NOT_FOUND"
      )
    }
    await expectCode(
      await recipient(`${invitations}?email=ignored`),
      404,
      "NOT_FOUND"
    )
    await expectCode(await recipient(`${invitations}/`), 404, "NOT_FOUND")
    await expectCode(
      await recipient(invitations, { body: {} }),
      404,
      "NOT_FOUND"
    )
    for (const name of [
      "list-user-invitations",
      "accept-invitation",
      "reject-invitation"
    ]) {
      const response = await recipient(
        `/api/auth/organization/${name}`,
        name === "list-user-invitations"
          ? {}
          : { body: { invitationId: accepted.id } }
      )
      expect(response.status).toBe(404)
      await response.body?.cancel()
    }
    const wallTime = Effect.runSync(Clock.currentTimeMillis)
    vi.setSystemTime(wallTime + 3 * 24 * 60 * 60 * 1000)
    try {
      expect(
        await readRecipientJson(await recipient(invitations), 200)
      ).toStrictEqual({
        invitations: []
      })
      for (const action of actions) {
        await expectCode(
          await recipient(`${invitations}/${action}`, {
            body: { invitationId: accepted.id }
          }),
          409,
          "INVITATION_UNAVAILABLE"
        )
      }
    } finally {
      vi.useRealTimers()
    }
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual(firstRead)
    expect(await readPrivateJson(await recipient(settings), 200)).toStrictEqual(
      initialSettings
    )
    expect(await readSession(recipient)).toStrictEqual(initialSession)

    expect(
      await readRecipientJson(
        await recipient(`${invitations}/reject`, {
          body: { invitationId: rejected.id }
        }),
        200
      )
    ).toStrictEqual({ action: "reject", invitationId: rejected.id })
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: [accepted]
    })
    expect(await readSession(recipient)).toStrictEqual(initialSession)
    expect(await readPrivateJson(await recipient(settings), 200)).toStrictEqual(
      initialSettings
    )

    expect(
      await readRecipientJson(
        await recipient(`${invitations}/accept`, {
          body: { invitationId: accepted.id }
        }),
        200
      )
    ).toStrictEqual({ action: "accept", invitationId: accepted.id })
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: []
    })
    expect((await readSession(recipient)).activeOrganizationId).toBe(
      acceptedOrganization.id
    )
    for (const row of [accepted, rejected]) {
      for (const action of actions) {
        await expectCode(
          await recipient(`${invitations}/${action}`, {
            body: { invitationId: row.id }
          }),
          404,
          "NOT_FOUND"
        )
      }
    }

    const anotherSession = browser(server.origin)
    const signIn = await anotherSession("/api/auth/sign-in/email", {
      body: { email, password: fixture.password }
    })
    expect(signIn.status).toBe(200)
    await signIn.body?.cancel()
    const organizations = [acceptedOrganization, baselineOrganization]
    for (const [call, activeOrganizationId] of [
      [recipient, acceptedOrganization.id],
      [anotherSession, null]
    ] as const) {
      const result = await readPrivateJson(await call(settings), 200)
      expect(result).toStrictEqual({
        organizations: expect.arrayContaining(organizations),
        activeOrganizationId
      })
      expect(
        (result as { organizations: unknown[] }).organizations
      ).toHaveLength(2)
    }
  } finally {
    capturedOtp = undefined
    await server.close()
  }
}, 15_000)

test("persists ordered static roles on acceptance and reauthorizes compound members in the opened organization", async () => {
  let capturedOtp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationAllowMultipleRoles: true,
    organizationCapacityPolicy: { invitationLimit: 1 },
    captureVerificationOtp: (code) => {
      capturedOtp = code
    }
  })
  try {
    const owner = browser(server.origin)
    const recipient = browser(server.origin)
    await signUp(owner, "multi.owner")
    const email = await signUp(recipient, "multi.recipient")
    await verify(recipient, {
      email,
      takeOtp: () => {
        const code = capturedOtp
        capturedOtp = undefined
        if (!code) throw new Error("Private fixture OTP was not delivered")
        return code
      }
    })
    const opened = await create(owner, "multi-opened")
    const ownerActive = await create(owner, "multi-owner-active")
    const path = `${settings}/people/${opened.id}`
    const readPeople = async (call: Browser) =>
      readPrivateJson(await call(path), 200)
    const initial = await readPeople(owner)
    expect(initial).toMatchObject({
      organizationId: opened.id,
      allowMultipleRoles: true,
      assignableRoles: ["owner", "admin", "member"],
      canInvite: true,
      invitations: [],
      capacity: { invitationLimitReached: false }
    })
    for (const body of [
      { email, selectedRoles: [] },
      { email, selectedRoles: ["member", "member"] },
      { email, selectedRoles: ["member,admin"] },
      { email, selectedRoles: ["member", "Owner"] },
      { email, selectedRoles: ["member", " admin"] },
      { email, selectedRoles: ["member", "custom"] },
      { email, selectedRoles: ["member", null] },
      { email, selectedRoles: "member" },
      { email, selectedRoles: ["member"], selectedRole: "admin" },
      { email, selectedRoles: ["member"], organizationId: ownerActive.id }
    ]) {
      const denied = await owner(path, { body })
      expect(await readPrivateJson(denied, 400)).toStrictEqual({
        code: "INVALID_INPUT"
      })
      expect(await readPeople(owner)).toStrictEqual(initial)
    }
    const role = "member,admin"
    const result = await readPrivateJson(
      await owner(path, {
        body: { email, selectedRoles: ["member", "admin"] }
      }),
      200
    )
    const { invitation } = result as {
      readonly invitation: { readonly id: string; readonly createdAt: string }
    }
    expect(result).toStrictEqual({
      organizationId: opened.id,
      invitation: {
        id: expect.any(String),
        email,
        role,
        status: "pending",
        createdAt: expect.any(String)
      }
    })
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: [
        {
          id: invitation.id,
          organizationName: opened.name,
          role,
          createdAt: invitation.createdAt
        }
      ]
    })
    const accept = `${invitations}/accept`
    const body = { invitationId: invitation.id }
    await expectCode(
      await recipient(accept, { body: { ...body, selectedRoles: ["owner"] } }),
      400,
      "INVALID_INPUT"
    )
    const raw = await recipient("/api/auth/organization/accept-invitation", {
      body
    })
    expect(raw.status).toBe(404)
    await raw.body?.cancel()
    expect(await readPeople(owner)).toMatchObject({
      invitations: [invitation],
      capacity: { invitationLimitReached: true }
    })
    expect(
      await readRecipientJson(await recipient(accept, { body }), 200)
    ).toStrictEqual({
      action: "accept",
      ...body
    })
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: []
    })
    expect(await readSession(recipient)).toMatchObject({
      activeOrganizationId: opened.id
    })
    const recipientActive = await create(recipient, "multi-recipient-active")
    const readOther = async (call: Browser, id: string) =>
      readPrivateJson(await call(`${settings}/people/${id}`), 200)
    const active = await readOther(recipient, recipientActive.id)
    const joined = await readPeople(owner)
    expect(await readPeople(recipient)).toMatchObject({
      organizationId: opened.id,
      canInvite: true,
      allowMultipleRoles: true,
      assignableRoles: ["admin", "member"],
      members: expect.arrayContaining([
        expect.objectContaining({ email, role })
      ]),
      invitations: [{ ...invitation, email, role, status: "accepted" }],
      capacity: { invitationLimitReached: false }
    })
    const nextEmail = "multi.next@example.test"
    const denied = await recipient(path, {
      body: { email: nextEmail, selectedRoles: ["admin", "owner"] }
    })
    expect(await readPrivateJson(denied, 403)).toStrictEqual({
      code: "FORBIDDEN"
    })
    expect(await readPeople(owner)).toStrictEqual(joined)
    const sent = await readPrivateJson(
      await recipient(path, {
        body: { email: nextEmail, selectedRoles: ["admin", "member"] }
      }),
      200
    )
    expect(sent).toStrictEqual({
      organizationId: opened.id,
      invitation: {
        id: expect.any(String),
        email: nextEmail,
        role: "admin,member",
        status: "pending",
        createdAt: expect.any(String)
      }
    })
    const left = await recipient(`${settings}/lifecycle/${opened.id}/leave`, {
      body: {}
    })
    expect(await readPrivateJson(left, 200)).toStrictEqual({
      organizationId: opened.id,
      action: "leave"
    })
    const afterLeave = await readPeople(owner)
    const stale = await recipient(path, {
      body: {
        email: "multi.stale@example.test",
        selectedRoles: ["admin", "member"]
      }
    })
    expect(await readPrivateJson(stale, 404)).toStrictEqual({
      code: "NOT_FOUND"
    })
    expect(await readPeople(owner)).toStrictEqual(afterLeave)
    expect(await readOther(recipient, recipientActive.id)).toStrictEqual(active)
    expect(await readOther(owner, ownerActive.id)).toMatchObject({
      invitations: []
    })
    expect(await readSession(recipient)).toMatchObject({
      activeOrganizationId: recipientActive.id
    })
    expect(await readSession(owner)).toMatchObject({
      activeOrganizationId: ownerActive.id
    })
  } finally {
    await server.close()
  }
}, 15_000)

test("Better Auth enforces the opened organization's roster cap on acceptance, not send", async () => {
  let capturedOtp: string | undefined
  const takeOtp = () => {
    const code = capturedOtp
    capturedOtp = undefined
    if (!code) throw new Error("Private fixture OTP was not delivered")
    return code
  }
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationCapacityPolicy: { membershipLimit: 2, invitationLimit: 1 },
    captureVerificationOtp: (code) => {
      capturedOtp = code
    }
  })
  try {
    const owner = browser(server.origin)
    const member = browser(server.origin)
    const recipient = browser(server.origin)
    await signUp(owner, "full.owner")
    const memberEmail = await signUp(member, "full.member")
    await verify(member, { email: memberEmail, takeOtp })
    const email = await signUp(recipient, "full.recipient")
    await verify(recipient, { email, takeOtp })
    const opened = await create(owner, "full-opened")
    const ownerActive = await create(owner, "owner-active")
    const recipientActive = await create(recipient, "recipient-active")
    const sessions = await Promise.all([
      readSession(owner),
      readSession(recipient)
    ])
    expect(sessions[0].activeOrganizationId).toBe(ownerActive.id)
    expect(sessions[1].activeOrganizationId).toBe(recipientActive.id)

    const path = `${settings}/people/${opened.id}`
    const getPeople = async (call: Browser) =>
      readPrivateJson(await call(path), 200)
    const first = await invite(owner, {
      organization: opened,
      email: memberEmail
    })
    const firstRow = {
      id: first.id,
      email: memberEmail,
      role: "member",
      status: "pending",
      createdAt: first.createdAt
    }
    const beforeFirstAcceptance = await getPeople(owner)
    expect(
      await readRecipientJson(
        await member(`${invitations}/accept`, {
          body: { invitationId: first.id }
        }),
        200
      )
    ).toStrictEqual({ action: "accept", invitationId: first.id })
    const afterFirstAcceptance = await getPeople(owner)
    const { members } = Schema.decodeUnknownSync(
      Schema.Struct({
        members: Schema.Array(
          Schema.Struct({ id: Schema.String, email: Schema.String })
        )
      })
    )(afterFirstAcceptance)
    const ownerEmail = "full.owner@example.test"
    const ownerId = members.find((row) => row.email === ownerEmail)?.id
    const memberId = members.find((row) => row.email === memberEmail)?.id
    if (!ownerId || !memberId || ownerId === memberId)
      throw new Error("Expected two distinct scoped memberships")
    const ownerViewer = { id: ownerId, canLeave: false }
    const ownerRow = {
      id: ownerId,
      name: "full.owner",
      email: ownerEmail,
      role: "owner"
    }
    const memberRow = {
      id: memberId,
      name: "full.member",
      email: memberEmail,
      role: "member"
    }
    const roster = expect.arrayContaining([ownerRow, memberRow])
    const acceptedRow = { ...firstRow, status: "accepted", canResend: false }
    const memberPeople = await getPeople(member)
    expect(memberPeople).toHaveProperty("members.length", 2)
    expect(memberPeople).toStrictEqual({
      viewerMembership: { id: memberId, canLeave: true },
      organizationId: opened.id,
      members: roster,
      invitations: [],
      canInvite: false
    })
    const memberSession = await readSession(member)
    await expectCode(await member(path, { body: { email } }), 403, "FORBIDDEN")
    expect(await getPeople(owner)).toStrictEqual(afterFirstAcceptance)
    expect(await readSession(member)).toStrictEqual(memberSession)

    const pending = await invite(owner, { organization: opened, email })
    const pendingRow = {
      id: pending.id,
      email,
      role: "member",
      status: "pending",
      createdAt: pending.createdAt
    }
    const beforeDenial = await getPeople(owner)
    const recipientSettings = {
      organizations: [recipientActive],
      activeOrganizationId: recipientActive.id
    }
    expect(await readPrivateJson(await recipient(settings), 200)).toStrictEqual(
      recipientSettings
    )
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: [pending]
    })
    await expectCode(
      await recipient(`${invitations}/accept`, {
        body: { invitationId: pending.id }
      }),
      409,
      "INVITATION_UNAVAILABLE"
    )
    expect(await getPeople(owner)).toStrictEqual(beforeDenial)
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: [pending]
    })
    expect(await readPrivateJson(await recipient(settings), 200)).toStrictEqual(
      recipientSettings
    )
    expect(
      await Promise.all([readSession(owner), readSession(recipient)])
    ).toStrictEqual(sessions)

    expect(beforeFirstAcceptance).toStrictEqual({
      viewerMembership: ownerViewer,
      organizationId: opened.id,
      members: [ownerRow],
      invitations: [{ ...firstRow, canResend: true }],
      canInvite: true,
      capacity: { membershipFull: false, invitationLimitReached: true }
    })
    expect(afterFirstAcceptance).toHaveProperty("members.length", 2)
    expect(afterFirstAcceptance).toStrictEqual({
      viewerMembership: ownerViewer,
      organizationId: opened.id,
      members: roster,
      invitations: [acceptedRow],
      canInvite: true,
      capacity: { membershipFull: true, invitationLimitReached: false }
    })
    expect(beforeDenial).toHaveProperty("members.length", 2)
    expect(beforeDenial).toHaveProperty("invitations.length", 2)
    expect(beforeDenial).toStrictEqual({
      viewerMembership: ownerViewer,
      organizationId: opened.id,
      members: roster,
      invitations: expect.arrayContaining([
        acceptedRow,
        { ...pendingRow, canResend: true }
      ]),
      canInvite: true,
      capacity: { membershipFull: true, invitationLimitReached: true }
    })
    expect(
      await readRecipientJson(
        await recipient(`${invitations}/reject`, {
          body: { invitationId: pending.id }
        }),
        200
      )
    ).toStrictEqual({ action: "reject", invitationId: pending.id })
    const afterReject = await getPeople(owner)
    expect(afterReject).toStrictEqual({
      viewerMembership: ownerViewer,
      organizationId: opened.id,
      members: roster,
      invitations: expect.arrayContaining([
        acceptedRow,
        { ...pendingRow, status: "rejected", canResend: false }
      ]),
      canInvite: true,
      capacity: { membershipFull: true, invitationLimitReached: false }
    })
    expect((afterReject as { members: unknown[] }).members).toHaveLength(2)
    expect(
      (afterReject as { invitations: unknown[] }).invitations
    ).toHaveLength(2)
    expect(
      await readRecipientJson(await recipient(invitations), 200)
    ).toStrictEqual({
      invitations: []
    })
    expect(await readPrivateJson(await recipient(settings), 200)).toStrictEqual(
      recipientSettings
    )
    expect(
      await Promise.all([readSession(owner), readSession(recipient)])
    ).toStrictEqual(sessions)
  } finally {
    capturedOtp = undefined
    await server.close()
  }
}, 15_000)

test("recipient invitation routes remain private and opted out without organization settings", async () => {
  const server = await startExample({ port: 0, database: "fixture" })
  try {
    const call = browser(server.origin)
    expect(await readRecipientJson(await call(invitations), 404)).toStrictEqual(
      {
        code: "NOT_FOUND"
      }
    )
    for (const action of ["accept", "reject"]) {
      await expectCode(
        await call(`${invitations}/${action}`, {
          body: { invitationId: "fixture" }
        }),
        404,
        "NOT_FOUND"
      )
    }
  } finally {
    await server.close()
  }
})
