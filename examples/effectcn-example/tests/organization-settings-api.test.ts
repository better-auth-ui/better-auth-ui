import { createConnection } from "node:net"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

import { createFixtureOrganizationSlugCheck } from "../server/organization-slug-check.ts"

const api = "/api/auth/organization-settings"
const slugCheck = `${api}/check-slug`
const settings = "/settings/organizations"
const context = (slug: string) => `/organization/@${slug}/settings`
const empty = { organizations: [], activeOrganizationId: null }
const shell = () =>
  Promise.resolve(
    '<!doctype html><html><head></head><body><main id="app"></main></body></html>'
  )

test("losing creation eligibility prevents another slug lookup", async () => {
  let memberships = 0
  const lookups: string[] = []
  const check = createFixtureOrganizationSlugCheck({
    readSession: () =>
      Promise.resolve({ session: { userId: "actor" }, user: { id: "actor" } }),
    countMemberships: () => Promise.resolve(memberships),
    checkSlug: (_headers, slug) => {
      lookups.push(slug)
      return Promise.resolve({ status: true, name: "Provider-only field" })
    },
    policy: { allowUserToCreateOrganization: true, organizationLimit: 1 }
  })
  const probe = () =>
    check(
      new Request(`http://127.0.0.1${slugCheck}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "synthetic-studio" })
      }),
      {
        exact: true,
        sameSite: true,
        sessionHeaders: new Headers({ Cookie: "fixture=synthetic" })
      }
    )
  expect(await readJson(await probe(), 200)).toStrictEqual({ available: true })
  memberships = 1
  expect(await readJson(await probe(), 403)).toStrictEqual({
    code: "ORGANIZATION_LIMIT_REACHED"
  })
  expect(lookups).toStrictEqual(["synthetic-studio"])
})

function browser(origin: string) {
  const cookies = new Map<string, string>()
  return async (
    path: string,
    options: {
      body?: unknown
      headers?: HeadersInit
      raw?: string
      omitOrigin?: true
    } = {}
  ) => {
    const headers = new Headers(options.headers)
    if (cookies.size > 0)
      headers.set("Cookie", [...cookies.values()].join("; "))
    const isPost = options.body !== undefined || options.raw !== undefined
    if (isPost) {
      if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/json")
      if (!options.omitOrigin && !headers.has("Origin"))
        headers.set("Origin", origin)
    }
    const response = await fetch(`${origin}${path}`, {
      headers,
      method: isPost ? "POST" : "GET",
      ...(isPost && { body: options.raw ?? JSON.stringify(options.body) }),
      redirect: "manual"
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1)[0]
      if (pair) cookies.set(pair.split("=", 1)[0] ?? "", pair)
    }
    return response
  }
}

type Browser = ReturnType<typeof browser>
type Identity = { id: string; name: string; slug: string }
type Snapshot = {
  organizations: Identity[]
  activeOrganizationId: string | null
}

async function readJson(response: Response, status: number): Promise<unknown> {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  return response.json()
}

async function signup(call: Browser, owner: string) {
  const email = `${owner}@example.test`
  const response = await call("/api/auth/sign-up/email", {
    body: {
      email,
      username: owner.replaceAll("-", "."),
      name: "Synthetic owner",
      password: fixture.password
    }
  })
  expect(response.ok).toBe(true)
  await response.body?.cancel()
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ")
  expect(cookie.length).toBeGreaterThan(0)
  return { email, cookie }
}

async function create(call: Browser, slug: string, name: string) {
  const response = await call(api, { body: { action: "create", slug, name } })
  const snapshot = (await readJson(response, 200)) as Snapshot
  const organization = snapshot.organizations.find((row) => row.slug === slug)
  expect(organization).toStrictEqual({ id: expect.any(String), name, slug })
  if (!organization) throw new Error("Expected created membership")
  expect(snapshot).toStrictEqual({
    organizations: expect.anything(),
    activeOrganizationId: organization.id
  })
  return organization
}

function expectPrivatePage(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
}

test.each(["~", ""])(
  "matches the configured slug prefix %j without changing the active organization",
  async (slugPrefix) => {
    const server = await startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationOptions: { slugPrefix },
      renderOrganizationDocument: shell
    })
    try {
      const owner = browser(server.origin)
      await signup(owner, "scope-owner")
      const opened = await create(owner, "opened", "Opened")
      const active = await create(owner, "active", "Active")
      const snapshot = {
        organizations: [active, opened],
        activeOrganizationId: active.id
      }
      const path = `/organization/${slugPrefix}${opened.slug}`
      for (const page of ["settings", "people"]) {
        const response = await owner(`${path}/${page}`)
        expectPrivatePage(response, 200)
        const html = await response.text()
        expect(html).toContain(`<p>${slugPrefix}opened</p>`)
        expect(html).toContain(
          `data-organization-context="${encodeURIComponent(JSON.stringify(opened))}"`
        )
      }
      const wrongPrefix = await owner(context(opened.slug))
      expectPrivatePage(wrongPrefix, 404)
      expect(await wrongPrefix.text()).toBe("")
      expect(await readJson(await owner(api), 200)).toStrictEqual(snapshot)
    } finally {
      await server.close()
    }
  }
)

test("checks one exact slug without reserving it or disclosing another tenant", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    renderOrganizationDocument: shell
  })
  try {
    const guest = browser(server.origin)
    const owner = browser(server.origin)
    const creator = browser(server.origin)
    await signup(owner, "availability-owner")
    await signup(creator, "availability-creator")
    const body = { slug: "synthetic-race" }
    expect(await readJson(await guest(slugCheck, { body }), 401)).toStrictEqual(
      {
        code: "UNAUTHENTICATED"
      }
    )
    for (const response of [
      await creator(slugCheck, { body, omitOrigin: true }),
      await creator(slugCheck, {
        body,
        headers: { Origin: "https://foreign.example.test" }
      }),
      await creator(slugCheck, {
        body,
        headers: { "Sec-Fetch-Site": "same-site" }
      })
    ]) {
      expect(await readJson(response, 403)).toStrictEqual({ code: "FORBIDDEN" })
    }
    for (const response of [
      await creator(slugCheck),
      await creator(`${slugCheck}?slug=synthetic-race`, { body }),
      await creator(`${slugCheck}/`, { body }),
      await creator("/api/auth/organization/check-slug", { body })
    ]) {
      expectPrivatePage(response, 404)
      await response.body?.cancel()
    }
    for (const response of [
      await creator(slugCheck, { body: { slug: ["one", "two"] } }),
      await creator(slugCheck, { body: { ...body, name: "other" } }),
      await creator(slugCheck, { body: { slug: " synthetic-race" } }),
      await creator(slugCheck, { body: { slug: "a".repeat(65) } }),
      await creator(slugCheck, {
        raw: `${" ".repeat(4096)}${JSON.stringify(body)}`
      })
    ]) {
      expect(await readJson(response, 400)).toStrictEqual({
        code: "INVALID_INPUT"
      })
    }
    expect(
      await readJson(await creator(slugCheck, { body }), 200)
    ).toStrictEqual({
      available: true
    })
    expect(await readJson(await creator(api), 200)).toStrictEqual(empty)
    const persisted = await create(owner, body.slug, "Another tenant")
    expect(
      await readJson(
        await creator(api, {
          body: { ...body, action: "create", name: "Later creation" }
        }),
        409
      )
    ).toStrictEqual({ code: "SLUG_UNAVAILABLE" })
    expect(
      await readJson(await creator(slugCheck, { body }), 200)
    ).toStrictEqual({
      available: false
    })
    expect(await readJson(await creator(api), 200)).toStrictEqual(empty)
    expect(await readJson(await owner(api), 200)).toStrictEqual({
      organizations: [persisted],
      activeOrganizationId: persisted.id
    })
  } finally {
    await server.close()
  }
})

test.each([
  [{ allow: false }, "ORGANIZATION_CREATION_DISABLED"],
  [{ organizationLimit: 1 }, "ORGANIZATION_LIMIT_REACHED"]
] as const)(
  "does not reveal availability to an ineligible creator (%j)",
  async (policy, code) => {
    const server = await startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationCreationPolicy: policy,
      renderOrganizationDocument: shell
    })
    try {
      const creator = browser(server.origin)
      await signup(creator, "availability-policy")
      const slug = "synthetic-quota"
      const consumeQuota = async () => {
        expect(
          await readJson(await creator(slugCheck, { body: { slug } }), 200)
        ).toStrictEqual({ available: true })
        const created = await creator(api, {
          body: { action: "create", slug, name: "Consumes quota" }
        })
        expect(await readJson(created, 200)).toStrictEqual({
          organizations: [
            { id: expect.any(String), slug, name: "Consumes quota" }
          ],
          activeOrganizationId: expect.any(String),
          creationEligibility: { allowed: false, code }
        })
      }
      if ("organizationLimit" in policy) await consumeQuota()
      const before = await readJson(await creator(api), 200)
      for (const exact of [slug, "an-unclaimed-slug"]) {
        expect(
          await readJson(
            await creator(slugCheck, { body: { slug: exact } }),
            403
          )
        ).toStrictEqual({ code })
      }
      expect(await readJson(await creator(api), 200)).toStrictEqual(before)
    } finally {
      await server.close()
    }
  }
)

test("limits checks per authenticated creator, without changing creation permissions", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    renderOrganizationDocument: shell
  })
  try {
    const creator = browser(server.origin)
    const other = browser(server.origin)
    await signup(creator, "availability-limited")
    await signup(other, "availability-unlimited")
    const body = { slug: "rate-limited-fixture" }
    for (let checks = 0; checks < 20; checks++) {
      expect(
        await readJson(await creator(slugCheck, { body }), 200)
      ).toStrictEqual({
        available: true
      })
    }
    expect(
      await readJson(await creator(slugCheck, { body }), 429)
    ).toStrictEqual({
      code: "RATE_LIMITED"
    })
    expect(await readJson(await other(slugCheck, { body }), 200)).toStrictEqual(
      {
        available: true
      }
    )
    expect(await readJson(await creator(api), 200)).toStrictEqual(empty)
    await create(creator, body.slug, "Creation is independent")
  } finally {
    await server.close()
  }
})

const customViews = {
  settings: { organizations: "workspaces" },
  organization: { settings: "profile", people: "members" }
}

test("admits canonical organization routes and bookmarks through the same private boundary", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationOptions: { viewPaths: customViews },
    renderOrganizationDocument: shell
  })
  try {
    const owner = browser(server.origin)
    const outsider = browser(server.origin)
    const signedOut = browser(server.origin)
    await signup(owner, "alias-owner")
    await signup(outsider, "alias-outsider")
    const opened = await create(owner, "opened", "Opened")
    const active = await create(owner, "active", "Active")
    const openedPath = "/organization/@opened"
    for (const pathname of [settings, "/settings/workspaces"]) {
      const response = await owner(pathname)
      expectPrivatePage(response, 200)
      expect(await response.text()).toContain(
        'data-organization-settings="true"'
      )
    }
    for (const tab of ["profile", "members", "settings", "people"]) {
      const pathname = `${openedPath}/${tab}?from=bookmark`
      const response = await owner(pathname)
      expectPrivatePage(response, 200)
      expect(await response.text()).toContain(
        '<a href="/settings/workspaces">Organizations</a>'
      )
      const forbidden = await outsider(pathname)
      expectPrivatePage(forbidden, 404)
      expect(await forbidden.text()).toBe("")
      const anonymous = await signedOut(pathname)
      expectPrivatePage(anonymous, 303)
      expect(anonymous.headers.get("Location")).toBe("/auth/sign-in")
      expect(await anonymous.text()).toBe("")
    }
    expect(await readJson(await owner(api), 200)).toStrictEqual({
      organizations: [active, opened],
      activeOrganizationId: active.id
    })
    expect(await readJson(await outsider(api), 200)).toStrictEqual(empty)
  } finally {
    await server.close()
  }
})

test.each([
  { settings: { organizations: "account" } },
  { settings: { organizations: "security" } },
  { settings: { organizations: "../account" } },
  { settings: { organizations: "%2F" } },
  { organization: { settings: "people" } },
  { organization: { people: "settings" } },
  { organization: { settings: "profile", people: "profile" } }
])("rejects unsafe or colliding view paths: %j", async (viewPaths) => {
  await expect(
    startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationOptions: { viewPaths },
      renderOrganizationDocument: shell
    }).then(async (server) => server.close())
  ).rejects.toThrow("Invalid organization view paths")
})

test("isolates owner memberships and scopes active context to a live session", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    ...{
      enableOrganizationSettings: true as const,
      renderOrganizationDocument: shell,
      renderAccountDocument: shell
    }
  })
  try {
    const alice = browser(server.origin)
    const bob = browser(server.origin)
    const guest = browser(server.origin)
    expect(await readJson(await guest(api), 401)).toStrictEqual({
      code: "UNAUTHENTICATED"
    })
    expect(
      await readJson(
        await guest(api, {
          body: { action: "create", name: "Guest", slug: "guest" }
        }),
        401
      )
    ).toStrictEqual({ code: "UNAUTHENTICATED" })
    const redirect = await guest(settings)
    expectPrivatePage(redirect, 303)
    expect(redirect.headers.get("Location")).toBe("/auth/sign-in")

    const { email, cookie } = await signup(alice, "synthetic-alice")
    await signup(bob, "synthetic-bob")
    expect(await readJson(await alice(api), 200)).toStrictEqual(empty)
    expect(await readJson(await bob(api), 200)).toStrictEqual(empty)
    const first = await create(alice, "first-fixture", "First <Fixture>")
    const other = await create(bob, "other-fixture", "Other Fixture")
    const second = await create(alice, "second-fixture", "Second Fixture")
    const oldAlice = {
      organizations: [first, second],
      activeOrganizationId: second.id
    }
    expect(await readJson(await bob(api), 200)).toStrictEqual({
      organizations: [other],
      activeOrganizationId: other.id
    })
    expect(await readJson(await alice(api), 200)).toStrictEqual(oldAlice)

    const page = await alice(context(first.slug))
    expectPrivatePage(page, 200)
    const html = await page.text()
    expect(html).toContain(
      `data-organization-context="${encodeURIComponent(JSON.stringify(first))}"`
    )
    expect(html).toContain("First &lt;Fixture&gt;")
    expect(html).not.toContain(second.name)
    expect(html).not.toContain(other.name)
    expect(html).not.toMatch(
      /Invitations|Delete organization|Organization roles|Teams/u
    )
    expect(await readJson(await alice(api), 200)).toStrictEqual(oldAlice)
    const denied = await alice(context(other.slug))
    expectPrivatePage(denied, 404)
    expect(await denied.text()).toBe("")
    const obsolete = await alice(`/organization/@${first.slug}/overview`)
    expectPrivatePage(obsolete, 404)
    expect(await obsolete.text()).toBe("")
    const list = await alice(settings)
    expectPrivatePage(list, 200)
    const listHtml = await list.text()
    expect(listHtml).toContain('data-organization-settings="true"')
    const accountPage = await alice("/settings/account")
    expectPrivatePage(accountPage, 200)
    const accountHtml = await accountPage.text()
    expect(accountHtml).toContain('data-organization-settings="true"')
    expect(accountHtml).toContain('data-account-settings="true"')

    expect(
      await readJson(
        await alice(api, {
          body: { action: "switch", organizationId: other.id }
        }),
        404
      )
    ).toStrictEqual({ code: "NOT_FOUND" })
    expect(await readJson(await alice(api), 200)).toStrictEqual(oldAlice)
    const next = { ...oldAlice, activeOrganizationId: first.id }
    expect(
      await readJson(
        await alice(api, {
          body: { action: "switch", organizationId: first.id }
        }),
        200
      )
    ).toStrictEqual(next)
    expect(await readJson(await alice(api), 200)).toStrictEqual(next)
    const current = await alice("/api/auth/get-session")
    expect(current.status).toBe(200)
    const providerData: unknown = await current.json()
    const providerSession =
      providerData &&
      typeof providerData === "object" &&
      "session" in providerData &&
      providerData.session
    const active =
      providerSession &&
      typeof providerSession === "object" &&
      "activeOrganizationId" in providerSession &&
      providerSession.activeOrganizationId
    expect(active).toBe(first.id)

    const secondSession = browser(server.origin)
    const signIn = await secondSession("/api/auth/sign-in/email", {
      body: { email, password: fixture.password }
    })
    expect(signIn.ok).toBe(true)
    await signIn.body?.cancel()
    expect(await readJson(await secondSession(api), 200)).toStrictEqual({
      ...next,
      activeOrganizationId: null
    })
    const signedOut = await alice("/api/auth/sign-out", { body: {} })
    expect(signedOut.ok).toBe(true)
    await signedOut.body?.cancel()
    expect(
      await readJson(await guest(api, { headers: { Cookie: cookie } }), 401)
    ).toStrictEqual({
      code: "UNAUTHENTICATED"
    })
    expect(await readJson(await secondSession(api), 200)).toStrictEqual({
      ...next,
      activeOrganizationId: null
    })
  } finally {
    await server.close()
  }
})

test("rejects foreign intent, invalid commands, and generic organization routes without mutation", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    ...{ enableOrganizationSettings: true as const }
  })
  try {
    const owner = browser(server.origin)
    await signup(owner, "synthetic-owner")
    const org = await create(owner, "retained-fixture", "Retained Fixture")
    const state = { organizations: [org], activeOrganizationId: org.id }
    const createBody = {
      action: "create",
      name: "Should not persist",
      slug: "not-persisted"
    }
    expect(
      await readJson(
        await owner(api, { body: createBody, omitOrigin: true }),
        403
      )
    ).toStrictEqual({ code: "FORBIDDEN" })
    for (const headers of [
      { Origin: "null" },
      { "Sec-Fetch-Site": "cross-site" },
      { "Sec-Fetch-Site": "same-site" }
    ]) {
      expect(
        await readJson(await owner(api, { body: createBody, headers }), 403)
      ).toStrictEqual({ code: "FORBIDDEN" })
    }
    expect(
      await readJson(await owner(api, { headers: { Origin: "null" } }), 403)
    ).toStrictEqual({ code: "FORBIDDEN" })
    expect(
      await readJson(await owner(`${api}?ignored=true`), 404)
    ).toStrictEqual({
      code: "NOT_FOUND"
    })
    for (const options of [
      { body: { ...createBody, userId: "not-an-owner" } },
      { body: { ...createBody, slug: "../escape" } },
      { body: { action: "switch", organizationId: null } },
      { body: { ...createBody, name: " " } },
      { body: { ...createBody, name: "a".repeat(101) } },
      { body: createBody, headers: { "Content-Type": "text/plain" } },
      { raw: "{" },
      { raw: " ".repeat(2049) }
    ]) {
      expect(await readJson(await owner(api, options), 400)).toStrictEqual({
        code: "INVALID_INPUT"
      })
    }
    expect(
      await readJson(
        await owner(api, { body: { ...createBody, slug: org.slug } }),
        409
      )
    ).toStrictEqual({ code: "SLUG_UNAVAILABLE" })
    const paths = [
      "list",
      "create",
      "set-active",
      "update",
      "delete",
      "invite-member",
      "list-teams",
      "create-role"
    ]
    for (const path of paths) {
      const response = await owner(
        `/api/auth/organization/${path}`,
        path === "list" ? {} : { body: { organizationId: org.id } }
      )
      expectPrivatePage(response, 404)
      expect(await response.text()).toBe("")
    }
    expect(await readJson(await owner(api), 200)).toStrictEqual(state)
  } finally {
    await server.close()
  }
})

test("counts joined organizations toward the creation limit without changing the active organization on denial", async () => {
  let verificationOtp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationCreationPolicy: { organizationLimit: 2 },
    captureVerificationOtp: (code) => {
      verificationOtp = code
    }
  })
  try {
    const owner = browser(server.origin)
    const recipient = browser(server.origin)
    const guest = browser(server.origin)
    await signup(owner, "policy-owner")
    const { email } = await signup(recipient, "policy-recipient")
    const eligible = { creationEligibility: { allowed: true } }
    const denial = { code: "ORGANIZATION_LIMIT_REACHED" }
    expect(await readJson(await guest(api), 401)).toStrictEqual({
      code: "UNAUTHENTICATED"
    })
    expect(await readJson(await recipient(api), 200)).toStrictEqual({
      ...empty,
      ...eligible
    })

    const joined = { id: expect.any(String), name: "Joined", slug: "joined" }
    const ownerSnapshot = (await readJson(
      await owner(api, {
        body: { action: "create", name: joined.name, slug: joined.slug }
      }),
      200
    )) as Snapshot
    expect(ownerSnapshot).toStrictEqual({
      organizations: [joined],
      activeOrganizationId: ownerSnapshot.organizations[0]?.id,
      ...eligible
    })
    const organizationId = ownerSnapshot.activeOrganizationId
    const sent = await recipient("/api/auth/email-otp/send-verification-otp", {
      body: { email, type: "email-verification" }
    })
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    if (!verificationOtp) throw new Error("Expected fixture verification OTP")
    const verified = await recipient("/api/auth/email-otp/verify-email", {
      body: { email, otp: verificationOtp }
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const { invitation } = (await readJson(
      await owner(`${api}/people/${organizationId}`, { body: { email } }),
      200
    )) as { invitation: { id: string } }
    expect(
      await readJson(
        await recipient(`${api}/user-invitations/accept`, {
          body: { invitationId: invitation.id }
        }),
        200
      )
    ).toStrictEqual({ action: "accept", invitationId: invitation.id })
    const membership = { ...joined, id: organizationId }
    expect(await readJson(await recipient(api), 200)).toStrictEqual({
      organizations: [membership],
      activeOrganizationId: organizationId,
      ...eligible
    })

    const atLimit = (await readJson(
      await recipient(api, {
        body: { action: "create", name: "Owned", slug: "owned" }
      }),
      200
    )) as Snapshot
    expect(atLimit).toStrictEqual({
      organizations: [
        membership,
        { id: expect.any(String), name: "Owned", slug: "owned" }
      ],
      activeOrganizationId: atLimit.organizations[1]?.id,
      creationEligibility: { allowed: false, ...denial }
    })
    for (const slug of ["not-created", "joined"]) {
      expect(
        await readJson(
          await recipient(api, {
            body: { action: "create", name: slug, slug }
          }),
          403
        )
      ).toStrictEqual(denial)
      expect(await readJson(await recipient(api), 200)).toStrictEqual(atLimit)
    }
    expect(await readJson(await owner(api), 200)).toStrictEqual(ownerSnapshot)

    const third = (await readJson(
      await owner(api, {
        body: { action: "create", name: "Third", slug: "third" }
      }),
      200
    )) as Snapshot
    const thirdId = third.activeOrganizationId
    const next = (await readJson(
      await owner(`${api}/people/${thirdId}`, { body: { email } }),
      200
    )) as { invitation: { id: string } }
    expect(
      await readJson(
        await recipient(`${api}/user-invitations/accept`, {
          body: { invitationId: next.invitation.id }
        }),
        200
      )
    ).toStrictEqual({ action: "accept", invitationId: next.invitation.id })
    const aboveLimit = {
      organizations: [
        ...atLimit.organizations,
        { id: thirdId, name: "Third", slug: "third" }
      ],
      activeOrganizationId: thirdId,
      creationEligibility: { allowed: false, ...denial }
    }
    expect(await readJson(await recipient(api), 200)).toStrictEqual(aboveLimit)
    expect(
      await readJson(
        await recipient(api, {
          body: { action: "create", name: "Still denied", slug: "third" }
        }),
        403
      )
    ).toStrictEqual(denial)
    expect(await readJson(await recipient(api), 200)).toStrictEqual(aboveLimit)
  } finally {
    await server.close()
  }
})

test.each([
  { policy: { organizationLimit: 0 }, code: "ORGANIZATION_LIMIT_REACHED" },
  {
    policy: { allow: false, organizationLimit: 0 },
    code: "ORGANIZATION_CREATION_DISABLED"
  }
])(
  "denies direct creation with $code even with no memberships",
  async ({ policy, code }) => {
    const server = await startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationCreationPolicy: policy
    })
    try {
      const owner = browser(server.origin)
      await signup(owner, "policy-denied")
      const body = {
        action: "create",
        name: "Not created",
        slug: "not-created"
      }
      expect(await readJson(await owner(api, { body }), 403)).toStrictEqual({
        code
      })
      for (const extra of [
        { userId: "another-user" },
        { organizationLimit: 9 }
      ]) {
        expect(
          await readJson(await owner(api, { body: { ...body, ...extra } }), 400)
        ).toStrictEqual({ code: "INVALID_INPUT" })
      }
      expect(await readJson(await owner(api), 200)).toStrictEqual({
        ...empty,
        creationEligibility: { allowed: false, code }
      })
    } finally {
      await server.close()
    }
  }
)

test.each([-1, 0.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
  "rejects invalid fixture organization limit %s",
  async (organizationLimit) => {
    const result = startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationCreationPolicy: { organizationLimit }
    }).then((server) => server.close())
    await expect(result).rejects.toThrow(
      "Organization creation limit must be a nonnegative safe integer."
    )
  }
)

test("keeps organization routes opted out by default and preserves fixture sign-in", async () => {
  const server = await startExample({ port: 0, database: "fixture" })
  try {
    const call = browser(server.origin)
    const signIn = await call("/api/auth/sign-in/email", {
      body: { email: fixture.email, password: fixture.password }
    })
    expect(signIn.ok).toBe(true)
    await signIn.body?.cancel()
    for (const path of [api, settings, context("not-enabled")]) {
      const response = await call(path)
      expect(response.status).toBe(404)
      await response.body?.cancel()
    }
  } finally {
    await server.close()
  }
})

async function submitTogether(
  origin: string,
  cookie: string,
  slugs: readonly [string, string]
) {
  const url = new URL(origin)
  expect(url.hostname).toBe("127.0.0.1")
  const socket = createConnection({
    host: url.hostname,
    port: Number(url.port)
  })
  socket.setTimeout(5000, () => {
    socket.destroy(new Error("Local create pair timed out"))
  })
  try {
    // Send both ordinary JSON requests in one write so server admission does
    // not depend on which of two client sockets Node happens to read first.
    socket.write(
      slugs
        .map((slug, index) => {
          const body = JSON.stringify({ action: "create", name: slug, slug })
          return [
            `POST ${api} HTTP/1.1`,
            `Host: ${url.host}`,
            `Origin: ${origin}`,
            `Cookie: ${cookie}`,
            "Content-Type: application/json",
            `Content-Length: ${Buffer.byteLength(body)}`,
            `Connection: ${index === 0 ? "keep-alive" : "close"}`,
            "",
            body
          ].join("\r\n")
        })
        .join("")
    )
    const chunks: Buffer[] = []
    for await (const chunk of socket)
      chunks.push(Buffer.from(chunk as Uint8Array))
    const wire = Buffer.concat(chunks)
    let offset = 0
    const attempts = slugs.map((slug) => {
      const boundary = wire.indexOf("\r\n\r\n", offset)
      if (boundary === -1) throw new Error("Expected a fixture response header")
      const [line, ...fields] = wire
        .toString("utf8", offset, boundary)
        .split("\r\n")
      const status = /^HTTP\/1\.1 (\d{3}) /u.exec(line ?? "")?.[1]
      const headers = new Headers(
        fields.map((field): [string, string] => {
          const colon = field.indexOf(":")
          return [field.slice(0, colon), field.slice(colon + 1).trim()]
        })
      )
      const length = headers.get("Content-Length")
      if (!status || !length)
        throw new Error("Expected a fixed-length fixture response")
      const start = boundary + 4
      offset = start + Number(length)
      const response = new Response(wire.toString("utf8", start, offset), {
        status: Number(status),
        headers
      })
      return { slug, response }
    })
    expect(offset).toBe(wire.length)
    return attempts
  } finally {
    socket.destroy()
  }
}

const createBody = (slug: string) => ({
  action: "create",
  name: slug,
  slug
})

test.each(["sequential", "simultaneous"] as const)(
  "%s creates honor the same actor's quota without reserving the denied slug",
  async (order) => {
    const server = await startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationCreationPolicy: { organizationLimit: 1 }
    })
    try {
      const actor = browser(server.origin)
      const other = browser(server.origin)
      const { cookie } = await signup(actor, "cap-first")
      await signup(other, "cap-second")
      const available = { ...empty, creationEligibility: { allowed: true } }
      expect(await readJson(await actor(api), 200)).toStrictEqual(available)
      expect(await readJson(await other(api), 200)).toStrictEqual(available)
      const slugs = ["capacity-first", "capacity-second"] as const
      const submit = async (slug: string) => ({
        slug,
        response: await actor(api, { body: createBody(slug) })
      })
      const attempts =
        order === "simultaneous"
          ? await submitTogether(server.origin, cookie, slugs)
          : [await submit(slugs[0]), await submit(slugs[1])]
      const statuses = attempts.map(({ response }) => response.status)
      expect(
        order === "sequential" ? statuses : statuses.sort((a, b) => a - b)
      ).toStrictEqual([200, 403])
      const winner = attempts.find(({ response }) => response.status === 200)
      const loser = attempts.find(({ response }) => response.status === 403)
      if (!winner || !loser)
        throw new Error("Expected one creation and one quota denial")
      const denied = { code: "ORGANIZATION_LIMIT_REACHED" }
      const atLimit = (await readJson(winner.response, 200)) as Snapshot
      expect(atLimit).toStrictEqual({
        organizations: [
          { id: expect.any(String), name: winner.slug, slug: winner.slug }
        ],
        activeOrganizationId: atLimit.organizations[0]?.id,
        creationEligibility: { allowed: false, ...denied }
      })
      expect(await readJson(loser.response, 403)).toStrictEqual(denied)
      expect(await readJson(await actor(api), 200)).toStrictEqual(atLimit)
      expect(await readJson(await other(api), 200)).toStrictEqual(available)
      const reusable = (await readJson(
        await other(api, { body: createBody(loser.slug) }),
        200
      )) as Snapshot
      expect(reusable).toStrictEqual({
        organizations: [
          { id: expect.any(String), name: loser.slug, slug: loser.slug }
        ],
        activeOrganizationId: reusable.organizations[0]?.id,
        creationEligibility: { allowed: false, ...denied }
      })
      expect(await readJson(await other(api), 200)).toStrictEqual(reusable)
      expect(await readJson(await actor(api), 200)).toStrictEqual(atLimit)
    } finally {
      await server.close()
    }
  }
)
