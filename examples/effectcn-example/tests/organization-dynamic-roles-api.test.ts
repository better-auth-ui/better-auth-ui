import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const catalogue = `${settings}/dynamic-roles`
const roles = (organizationId: string) => `${catalogue}/${organizationId}`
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

async function expectProviderRoutesHidden(
  client: Caller,
  organizationId: string
) {
  for (const [path, body] of [
    [`list-roles?organizationId=${organizationId}`, undefined],
    [`get-role?organizationId=${organizationId}&roleName=reporting`, undefined],
    ["create-role", { organizationId, role: "blocked", permission: {} }],
    [
      "update-role",
      { organizationId, roleName: "reporting", data: { roleName: "changed" } }
    ],
    ["delete-role", { organizationId, roleName: "reporting" }]
  ] as const) {
    const response = await client.send(`/api/auth/organization/${path}`, body)
    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
    expect(response.headers.has("Set-Cookie")).toBe(false)
    expect(response.headers.has("Location")).toBe(false)
    expect(await response.text()).toBe("")
  }
}

const notFound = { code: "NOT_FOUND" }

test("keeps the catalogue and fixture provider seeding off by default", async () => {
  const server = await startExample(fixtureOptions)
  try {
    const owner = caller(server.origin)
    await signup(owner, "cataloguedefault")
    const organizationId = await createOrganization(owner, "catalogue-off")
    for (const path of [
      roles(organizationId),
      `${roles(organizationId)}?enabled=true`
    ]) {
      await expectPrivate(await owner.send(path), 404, notFound)
    }
    expect(server.organizationDynamicRoleFixture).toBeUndefined()
    await expectProviderRoutesHidden(owner, organizationId)
  } finally {
    await server.close()
  }
})

test("rejects trusted opt-in outside the disposable loopback organization fixture", async () => {
  const optedIn = {
    ...fixtureOptions,
    enableOrganizationDynamicRoles: true
  } as const
  for (const options of [
    { port: 0, database: "fixture", enableOrganizationDynamicRoles: true },
    { ...optedIn, database: "neon" },
    { ...optedIn, publicOrigin: "http://not-loopback.invalid:3100" }
  ] as const) {
    await expect(
      startExample(options).then((server) => server.close())
    ).rejects.toThrow("require the disposable loopback")
  }
})

test("reads only provider-backed roles of the opened organization using live provider authorization", async () => {
  let otp: string | undefined
  const options = {
    ...fixtureOptions,
    enableOrganizationDynamicRoles: true,
    captureVerificationOtp: (code: string) => {
      otp = code
    }
  } as const
  const server = await startExample(options)
  try {
    const owner = caller(server.origin)
    const reader = caller(server.origin)
    await signup(owner, "catalogueowner")
    const email = await signup(reader, "cataloguereader")
    const opened = await createOrganization(owner, "catalogue-opened")
    await expectPrivate(await owner.send(roles(opened)), 200, {
      organizationId: opened,
      roles: []
    })
    const active = await createOrganization(reader, "catalogue-active")

    expect(
      (
        await reader.send("/api/auth/email-otp/send-verification-otp", {
          email,
          type: "email-verification"
        })
      ).status
    ).toBe(200)
    if (!otp) throw new Error("Missing fixture verification code")
    expect(
      (await reader.send("/api/auth/email-otp/verify-email", { email, otp }))
        .status
    ).toBe(200)
    const invited = await owner.send(`${settings}/people/${opened}`, { email })
    expect(invited.status).toBe(200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    await expectPrivate(
      await reader.send(`${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      { action: "accept", invitationId: invitation.id }
    )
    const switched = await reader.send(settings, {
      action: "switch",
      organizationId: active
    })
    expect(switched.status).toBe(200)
    await switched.body?.cancel()

    const provider = server.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing trusted provider role seeding")
    const first = await provider.createOrgRole({
      headers: owner.sessionHeaders(),
      body: {
        organizationId: opened,
        role: "reporting",
        permission: { invitation: ["create", "cancel"] }
      }
    })
    const other = await provider.createOrgRole({
      headers: reader.sessionHeaders(),
      body: {
        organizationId: active,
        role: "reporting",
        permission: { ac: ["read"] }
      }
    })
    expect(first.roleData.id).not.toBe(other.roleData.id)
    const openedCatalogue = {
      organizationId: opened,
      roles: [{ id: first.roleData.id, role: "reporting", permissionCount: 2 }]
    }
    const activeCatalogue = {
      organizationId: active,
      roles: [{ id: other.roleData.id, role: "reporting", permissionCount: 1 }]
    }
    const sessionPath = "/api/auth/get-session?disableRefresh=true"
    const session = await snapshot(reader, sessionPath)
    expect(session).toMatchObject({ session: { activeOrganizationId: active } })
    const peoplePath = `${settings}/people/${opened}`
    const people = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string; role: string }[]
    }
    const openedMember = people.members.find((member) => member.email === email)
    expect(openedMember?.role).toBe("member")
    if (!openedMember) throw new Error("Missing the opened membership")
    await expectPrivate(
      await owner.send(`${peoplePath}/member-roles/${openedMember.id}`, {
        roles: ["reporting"]
      }),
      400,
      { code: "INVALID_INPUT" }
    )

    await expectPrivate(await reader.send(roles(opened)), 200, openedCatalogue)
    await expectPrivate(await reader.send(roles(active)), 200, activeCatalogue)
    await expectPrivate(await owner.send(roles(active)), 404, notFound)
    await expectPrivate(await owner.send(roles("missing-org")), 404, notFound)
    await expectPrivate(await caller(server.origin).send(roles(opened)), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectPrivate(
      await reader.send(roles(opened), undefined, {
        "Sec-Fetch-Site": "cross-site"
      }),
      403,
      { code: "FORBIDDEN" }
    )
    await expectPrivate(await reader.send(catalogue), 404, notFound)
    await expectPrivate(
      await reader.send(`${roles(opened)}?organizationId=${active}`),
      400,
      { code: "INVALID_INPUT" }
    )
    await expectPrivate(
      await reader.send(roles(opened), { role: "blocked" }),
      404,
      notFound
    )
    await expectProviderRoutesHidden(owner, opened)
    await expectPrivate(await reader.send(roles(opened)), 200, openedCatalogue)
    await expectPrivate(await reader.send(roles(active)), 200, activeCatalogue)
    expect(await snapshot(owner, peoplePath)).toStrictEqual(people)
    expect(await snapshot(reader, sessionPath)).toStrictEqual(session)

    await expectPrivate(
      await reader.send(`${settings}/lifecycle/${opened}/leave`, {}),
      200,
      { organizationId: opened, action: "leave" }
    )
    await expectPrivate(await reader.send(roles(opened)), 404, notFound)
    await expectPrivate(await owner.send(roles(opened)), 200, openedCatalogue)
  } finally {
    await server.close()
  }
})
