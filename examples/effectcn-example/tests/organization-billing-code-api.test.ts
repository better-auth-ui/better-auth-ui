import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const profile = (id: string) => `${settings}/profile/${id}`
const createBody = { action: "create", slug: "opened", name: "Opened" }
const updateBody = { action: "update", name: "Updated" }

type Identity = { id: string; slug: string; name: string }
type Listing = {
  organizations: Identity[]
  activeOrganizationId: string | null
}

function browser(origin: string) {
  let cookie = ""
  return async (path: string, body?: unknown) => {
    const headers = new Headers({ Origin: origin })
    if (cookie) headers.set("Cookie", cookie)
    if (body !== undefined) headers.set("Content-Type", "application/json")
    const response = await fetch(`${origin}${path}`, {
      headers,
      method: body === undefined ? "GET" : "POST",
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

async function readPrivate(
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

async function expectPrivate(
  response: Response,
  status: number,
  body: unknown
) {
  expect(await readPrivate(response, status)).toStrictEqual(body)
}

async function signup(call: Browser, username: string) {
  const email = `${username}@example.test`
  const response = await call("/api/auth/sign-up/email", {
    email,
    username,
    name: username,
    password: fixture.password
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
  return email
}

async function create(
  call: Browser,
  body: typeof createBody & { billingCode?: string | null }
): Promise<Identity> {
  const { organizations, activeOrganizationId: id } = (await readPrivate(
    await call(settings, body),
    200
  )) as Listing
  if (!id) throw new Error("Organization was not created and activated")
  const created = { id, name: body.name, slug: body.slug }
  expect(organizations.find(({ slug }) => slug === body.slug)).toStrictEqual(
    created
  )
  return created
}

const options = {
  port: 0,
  database: "fixture" as const,
  enableOrganizationSettings: true as const
}
const invalid = { code: "INVALID_INPUT" }
const empty = { organizations: [], activeOrganizationId: null }

const fixtureServer = (organizationBillingCode?: "writable" | "read-only") =>
  startExample({
    ...options,
    ...(organizationBillingCode && { organizationBillingCode })
  })

async function verify(
  call: Browser,
  email: string,
  code: () => string | undefined
) {
  const sent = await call("/api/auth/email-otp/send-verification-otp", {
    email,
    type: "email-verification"
  })
  expect(sent.status).toBe(200)
  await sent.body?.cancel()
  const otp = code()
  if (!otp) throw new Error("Missing fixture verification code")
  const verified = await call("/api/auth/email-otp/verify-email", {
    email,
    otp
  })
  expect(verified.status).toBe(200)
  await verified.body?.cancel()
}

test("stores and clears billing code on the opened org only", async () => {
  const server = await fixtureServer("writable")
  try {
    const owner = browser(server.origin)
    await signup(owner, "billing.owner")
    const billingCode = "  A-42  "
    const opened = await create(owner, { ...createBody, billingCode })
    const explicitNull = await create(owner, {
      ...createBody,
      name: "Explicit null",
      slug: "explicit-null",
      billingCode: null
    })
    const active = await create(owner, {
      ...createBody,
      name: "Active",
      slug: "active"
    })
    const path = profile(opened.id)
    const initial = {
      ...opened,
      logo: null,
      canUpdate: true,
      billingCode
    }
    expect(await readPrivate(await owner(path), 200)).toStrictEqual(initial)
    const document = await owner(`/organization/@${opened.slug}/settings`)
    expect(document.status).toBe(200)
    const html = await document.text()
    expect(html).toContain("data-organization-context=")
    expect(html).not.toContain("A-42")
    await expectPrivate(await owner(profile(active.id)), 200, {
      ...active,
      logo: null,
      canUpdate: true,
      billingCode: null
    })
    await expectPrivate(await owner(profile(explicitNull.id)), 200, {
      ...explicitNull,
      logo: null,
      canUpdate: true,
      billingCode: null
    })

    const renamed = { ...initial, name: "Updated" }
    await expectPrivate(await owner(path, updateBody), 200, renamed)
    const bounded = {
      ...renamed,
      slug: "renamed",
      billingCode: "x".repeat(128)
    }
    await expectPrivate(
      await owner(path, {
        ...updateBody,
        slug: bounded.slug,
        billingCode: bounded.billingCode
      }),
      200,
      bounded
    )
    await expectPrivate(
      await owner(path, { action: "logo", logo: null, billingCode: "forged" }),
      400,
      invalid
    )
    await expectPrivate(
      await owner(path, { action: "logo", logo: null }),
      200,
      bounded
    )
    await expectPrivate(await owner(path), 200, bounded)

    const cleared = { ...bounded, billingCode: null }
    await expectPrivate(
      await owner(path, { ...updateBody, billingCode: null }),
      200,
      cleared
    )
    await expectPrivate(await owner(path), 200, cleared)
    await expectPrivate(await owner(profile(active.id)), 200, {
      ...active,
      logo: null,
      canUpdate: true,
      billingCode: null
    })
    await expectPrivate(await owner(settings), 200, {
      organizations: [
        active,
        explicitNull,
        { ...opened, name: "Updated", slug: "renamed" }
      ],
      activeOrganizationId: active.id
    })
  } finally {
    await server.close()
  }
})

test("rejects malformed inputs without a write or switch", async () => {
  const server = await fixtureServer("writable")
  try {
    const owner = browser(server.origin)
    await signup(owner, "billing.validation")
    const forged = [
      { billingCode: 42 },
      { billingCode: ["A"] },
      { billingCode: { value: "A" } },
      { billingCode: "x".repeat(129) },
      { billingCode: true },
      { fields: { billingCode: "A" } },
      { unknown: "value" },
      { billingCode: "A", organizationId: "forged" }
    ]
    for (const extra of forged) {
      await expectPrivate(
        await owner(settings, { ...createBody, ...extra }),
        400,
        invalid
      )
      expect(await readPrivate(await owner(settings), 200)).toStrictEqual(empty)
    }
    const opened = await create(owner, createBody)
    const accepted = {
      ...opened,
      logo: null,
      canUpdate: true,
      billingCode: null
    }
    const listing = { organizations: [opened], activeOrganizationId: opened.id }
    for (const extra of forged) {
      await expectPrivate(
        await owner(profile(opened.id), { ...updateBody, ...extra }),
        400,
        invalid
      )
      await expectPrivate(await owner(profile(opened.id)), 200, accepted)
      await expectPrivate(await owner(settings), 200, listing)
    }
    const switchBody = { action: "switch", organizationId: opened.id }
    await expectPrivate(
      await owner(settings, { ...switchBody, billingCode: "forged" }),
      400,
      invalid
    )
    await expectPrivate(await owner(settings), 200, listing)
    await expectPrivate(await owner(settings, switchBody), 200, listing)
  } finally {
    await server.close()
  }
})

test.each([undefined, "read-only"] as const)(
  "rejects billing code in %s mode but preserves safe edits",
  async (policy) => {
    const server = await fixtureServer(policy)
    try {
      const owner = browser(server.origin)
      await signup(owner, "billing.policy")
      for (const billingCode of ["A", null]) {
        await expectPrivate(
          await owner(settings, { ...createBody, billingCode }),
          400,
          invalid
        )
        await expectPrivate(await owner(settings), 200, empty)
      }
      const opened = await create(owner, createBody)
      const path = profile(opened.id)
      const original = {
        ...opened,
        logo: null,
        canUpdate: true,
        ...(policy && { billingCode: null })
      }
      expect(await readPrivate(await owner(path), 200)).toStrictEqual(original)
      for (const billingCode of ["A", null]) {
        await expectPrivate(
          await owner(path, { ...updateBody, billingCode }),
          400,
          invalid
        )
        await expectPrivate(await owner(path), 200, original)
        await expectPrivate(await owner(settings), 200, {
          organizations: [opened],
          activeOrganizationId: opened.id
        })
      }
      await expectPrivate(
        await owner(path, { ...updateBody, slug: "renamed" }),
        200,
        { ...original, name: "Updated", slug: "renamed" }
      )
    } finally {
      await server.close()
    }
  }
)

test("retains permissions and hides provider routes", async () => {
  let captured: string | undefined
  const server = await startExample({
    ...options,
    organizationBillingCode: "writable",
    captureVerificationOtp: (code) => {
      captured = code
    }
  })
  try {
    const owner = browser(server.origin)
    const member = browser(server.origin)
    const guest = browser(server.origin)
    await signup(owner, "billing.permissions")
    const email = await signup(member, "billing.member")
    await verify(member, email, () => captured)
    const creation = { ...createBody, billingCode: "owner-supplied" }
    const opened = await create(owner, creation)
    const path = profile(opened.id)
    const edit = { ...updateBody, billingCode: "forged" }
    await expectPrivate(await guest(path, edit), 401, {
      code: "UNAUTHENTICATED"
    })
    await expectPrivate(await member(path), 404, { code: "NOT_FOUND" })
    await expectPrivate(await member(path, edit), 404, { code: "NOT_FOUND" })
    const invitation = (await readPrivate(
      await owner(`${settings}/people/${opened.id}`, { email }),
      200
    )) as { invitation: { id: string } }
    await readPrivate(
      await member(`${settings}/user-invitations/accept`, {
        invitationId: invitation.invitation.id
      }),
      200
    )
    const current = {
      ...opened,
      logo: null,
      canUpdate: true,
      billingCode: creation.billingCode
    }
    await expectPrivate(await member(path), 200, {
      ...current,
      canUpdate: false
    })
    await expectPrivate(await member(path, edit), 403, { code: "FORBIDDEN" })
    await expectPrivate(await member(settings), 200, {
      organizations: [opened],
      activeOrganizationId: opened.id
    })
    const rawUpdate = await owner("/api/auth/organization/update", {
      organizationId: opened.id,
      data: edit
    })
    expect(rawUpdate.status).toBe(404)
    await rawUpdate.body?.cancel()
    const rawList = await owner("/api/auth/organization/list")
    expect(rawList.status).toBe(404)
    await rawList.body?.cancel()
    await expectPrivate(await owner(path), 200, current)
  } finally {
    await server.close()
  }
})

test("hydrates descriptor metadata without enabling field writes", async () => {
  const descriptor = {
    name: "billingCode",
    type: "string",
    label: "Fixture billing code",
    defaultValue: "FORM-ONLY",
    readOnly: false
  } as const
  const raw = {
    ...descriptor,
    value: "not-metadata",
    render: () => {
      throw new Error("Unexpected descriptor callback")
    }
  }
  const server = await startExample({
    ...options,
    organizationOptions: { modelFields: { organization: [raw] } },
    renderOrganizationDocument: () => Promise.resolve('<main id="app"></main>')
  })
  try {
    const owner = browser(server.origin)
    await signup(owner, "billing.descriptor")
    await expectPrivate(
      await owner(settings, { ...createBody, billingCode: "FORM-ONLY" }),
      400,
      invalid
    )
    const opened = await create(owner, createBody)
    const page = await owner(`/organization/@${opened.slug}/settings`)
    expect(page.status).toBe(200)
    const html = await page.text()
    const optionsMatch = /data-organization-options="([^"]+)"/u.exec(html)
    const contextMatch = /data-organization-context="([^"]+)"/u.exec(html)
    const hydrated = JSON.parse(decodeURIComponent(optionsMatch?.[1] ?? ""))
    const context = JSON.parse(decodeURIComponent(contextMatch?.[1] ?? ""))
    expect(hydrated).toStrictEqual({
      slugPrefix: "@",
      modelFields: { organization: [descriptor] }
    })
    expect(context).toStrictEqual(opened)
    await expectPrivate(await owner(profile(opened.id)), 200, {
      ...opened,
      logo: null,
      canUpdate: true
    })
  } finally {
    await server.close()
  }
})

test("requires a valid policy and loopback fixture", async () => {
  const trusted = { organizationBillingCode: "writable" as const }
  await expect(
    startExample({
      ...options,
      ...trusted,
      publicOrigin: "https://outside.example.test"
    })
  ).rejects.toThrow(/disposable loopback/u)
  await expect(
    startExample({ ...options, ...trusted, database: "neon" })
  ).rejects.toThrow(/disposable loopback/u)
  const disabled = { port: 0, database: "fixture" as const, ...trusted }
  await expect(
    startExample(disabled).then((server) => server.close())
  ).rejects.toThrow(/disposable loopback/u)
  const unexpected = { ...options }
  Reflect.set(unexpected, "organizationBillingCode", "unsupported")
  await expect(
    startExample(unexpected).then((server) => server.close())
  ).rejects.toThrow(/valid policy/u)
})
