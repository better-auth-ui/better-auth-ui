import { expect, test } from "vitest"
import { createFixtureOrganizationLifecycle } from "../server/organization-lifecycle.ts"
import { fixture, startExample } from "../server/example.ts"

const settings = "/api/auth/organization-settings"
const base = `${settings}/lifecycle`
const lifecycle = (id: string) => `${base}/${id}`
const people = (id: string) => `${settings}/people/${id}`
const post = { raw: "{}" }

type CallOptions = {
  readonly raw?: string
  readonly headers?: HeadersInit
  readonly method?: string
  readonly omitOrigin?: boolean
  readonly ignoreCookies?: boolean
}

function browser(origin: string) {
  let cookie: string | undefined
  return async (path: string, options: CallOptions = {}) => {
    const headers = new Headers(options.headers)
    if (cookie) headers.set("Cookie", cookie)
    if (options.raw !== undefined) {
      if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/json")
      if (!options.omitOrigin && !headers.has("Origin"))
        headers.set("Origin", origin)
    }
    const response = await fetch(`${origin}${path}`, {
      headers,
      method: options.method ?? (options.raw === undefined ? "GET" : "POST"),
      ...(options.raw === undefined ? {} : { body: options.raw }),
      redirect: "manual"
    })
    const cookies = response.headers.getSetCookie()
    if (!options.ignoreCookies && cookies.length > 0)
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    return response
  }
}

type Browser = ReturnType<typeof browser>
type Organization = {
  readonly id: string
  readonly name: string
  readonly slug: string
}

function expectPrivate(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  expect(response.headers.has("Location")).toBe(false)
}

async function expectJson(response: Response, status: number, body: unknown) {
  expectPrivate(response, status)
  expect(response.headers.get("Content-Type")).toContain("application/json")
  expect(await response.json()).toStrictEqual(body)
}

const send = (call: Browser, path: string, body: unknown) =>
  call(path, { raw: JSON.stringify(body) })

async function signup(call: Browser, username: string) {
  const email = `${username}@example.test`
  const response = await send(call, "/api/auth/sign-up/email", {
    username,
    name: username,
    email,
    password: fixture.password
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
  return email
}

async function create(call: Browser, slug: string): Promise<Organization> {
  const response = await send(call, settings, {
    action: "create",
    slug,
    name: slug
  })
  expectPrivate(response, 200)
  const { activeOrganizationId } = (await response.json()) as {
    activeOrganizationId: string
  }
  expect(activeOrganizationId).toBeTypeOf("string")
  return { id: activeOrganizationId, name: slug, slug }
}

async function expectSelection(
  call: Browser,
  active: Organization | null,
  organizations: readonly Organization[]
) {
  const list = await call(settings)
  expectPrivate(list, 200)
  const snapshot = (await list.json()) as { organizations: unknown[] }
  expect(snapshot).toStrictEqual({
    activeOrganizationId: active?.id ?? null,
    organizations: expect.arrayContaining([...organizations])
  })
  expect(snapshot.organizations).toHaveLength(organizations.length)
  const session = await call("/api/auth/get-session?disableRefresh=true")
  expect(session.status).toBe(200)
  expect(await session.json()).toMatchObject({
    session: { activeOrganizationId: active?.id ?? null }
  })
}

async function openServer(disableOrganizationDeletion = false) {
  let otp: string | undefined
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    disableOrganizationDeletion,
    captureVerificationOtp: (code) => {
      otp = code
    },
    renderOrganizationDocument: () => Promise.resolve('<main id="app"></main>')
  })
  async function join(owner: Browser, target: Organization, member: Browser) {
    const email = await signup(member, "lifecycle.member")
    const sent = await send(
      member,
      "/api/auth/email-otp/send-verification-otp",
      { email, type: "email-verification" }
    )
    expect(sent.status).toBe(200)
    await sent.body?.cancel()
    expect(otp).toBeTypeOf("string")
    const verified = await send(member, "/api/auth/email-otp/verify-email", {
      email,
      otp
    })
    expect(verified.status).toBe(200)
    await verified.body?.cancel()
    const invited = await send(owner, people(target.id), { email })
    expectPrivate(invited, 200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    await expectJson(
      await send(member, `${settings}/user-invitations/accept`, {
        invitationId: invitation.id
      }),
      200,
      {
        action: "accept",
        invitationId: invitation.id
      }
    )
  }
  return { ...server, join, browser: () => browser(server.origin) }
}

test.each([false, true])(
  "member cannot delete the opened organization and can leave it (active target: %s)",
  async (activeTarget) => {
    const server = await openServer()
    try {
      const owner = server.browser()
      const member = server.browser()
      await signup(owner, "lifecycle.owner")
      const opened = await create(owner, "opened")
      await server.join(owner, opened, member)
      const selected = await create(member, "selected")
      const organizations = expect.arrayContaining([opened, selected])
      if (activeTarget) {
        await expectJson(
          await send(member, settings, {
            action: "switch",
            organizationId: opened.id
          }),
          200,
          {
            organizations,
            activeOrganizationId: opened.id
          }
        )
      }
      const document = await member("/organization/@opened/settings")
      expectPrivate(document, 200)
      expect(await document.text()).toContain(
        encodeURIComponent(JSON.stringify(opened))
      )
      const path = lifecycle(opened.id)
      await expectJson(await member(path), 200, {
        organizationId: opened.id,
        canDelete: false
      })
      await expectJson(await member(`${path}/delete`, post), 403, {
        code: "FORBIDDEN"
      })
      await expectSelection(member, activeTarget ? opened : selected, [
        opened,
        selected
      ])
      await expectJson(await member(`${path}/leave`, post), 200, {
        organizationId: opened.id,
        action: "leave"
      })
      await expectSelection(member, activeTarget ? null : selected, [selected])
      await expectJson(await member(path), 404, { code: "NOT_FOUND" })
      await expectJson(await owner(path), 200, {
        organizationId: opened.id,
        canDelete: true
      })
      await expectSelection(owner, opened, [opened])
      const roster = await owner(people(opened.id))
      expectPrivate(roster, 200)
      expect(await roster.json()).toMatchObject({
        members: [{ role: "owner" }]
      })
    } finally {
      await server.close()
    }
  }
)

test.each([false, true])(
  "owner deletes precisely the captured target (active target: %s)",
  async (activeTarget) => {
    const server = await openServer()
    try {
      const owner = server.browser()
      await signup(owner, "lifecycle.owner")
      const other = await create(owner, "other")
      const active = await create(owner, "active")
      const target = activeTarget ? active : other
      const kept = activeTarget ? other : active
      const path = lifecycle(target.id)
      await expectJson(await owner(path), 200, {
        organizationId: target.id,
        canDelete: true
      })
      await expectSelection(owner, active, [other, active])
      await expectJson(await owner(`${path}/delete`, post), 200, {
        organizationId: target.id,
        action: "delete"
      })
      await expectSelection(owner, activeTarget ? null : kept, [kept])
      await expectJson(await owner(path), 404, { code: "NOT_FOUND" })
      await expectJson(await owner(`${path}/delete`, post), 404, {
        code: "NOT_FOUND"
      })
      const missing = await owner(`/organization/@${target.slug}/settings`)
      expectPrivate(missing, 404)
      expect(await missing.text()).toBe("")
    } finally {
      await server.close()
    }
  }
)

test("provider sole-owner refusal leaves membership and active organization unchanged", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    await signup(owner, "lifecycle.owner")
    const active = await create(owner, "active")
    const path = lifecycle(active.id)
    await expectJson(await owner(`${path}/leave`, post), 403, {
      code: "FORBIDDEN"
    })
    const capability = await owner(path)
    expectPrivate(capability, 200)
    expect(await capability.json()).toStrictEqual({
      organizationId: active.id,
      canDelete: true
    })
    await expectSelection(owner, active, [active])
  } finally {
    await server.close()
  }
})

test("disabled deletion denies even owners and is not advertised", async () => {
  const server = await openServer(true)
  try {
    const owner = server.browser()
    await signup(owner, "lifecycle.owner")
    const active = await create(owner, "active")
    const path = lifecycle(active.id)
    const capability = await owner(path)
    expectPrivate(capability, 200)
    expect(await capability.json()).toStrictEqual({
      organizationId: active.id,
      canDelete: false
    })
    await expectJson(await owner(`${path}/delete`, post), 403, {
      code: "FORBIDDEN"
    })
    await expectSelection(owner, active, [active])
  } finally {
    await server.close()
  }
})

test("denies stale, absent and unrelated sessions without exposing target information", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    const outsider = server.browser()
    const stale = server.browser()
    const guest = server.browser()
    await signup(owner, "lifecycle.owner")
    await signup(outsider, "lifecycle.outsider")
    await signup(stale, "lifecycle.stale")
    const target = await create(owner, "target")
    const selected = await create(outsider, "selected")
    const preserved = await create(stale, "preserved")
    const signedOut = await stale("/api/auth/sign-out", {
      ...post,
      ignoreCookies: true
    })
    expect(signedOut.status).toBe(200)
    await signedOut.body?.cancel()
    for (const [suffix, options] of [
      ["", {}],
      ["/delete", post],
      ["/leave", post]
    ] as const) {
      await expectJson(
        await stale(`${lifecycle(preserved.id)}${suffix}`, options),
        401,
        { code: "UNAUTHENTICATED" }
      )
      await expectJson(
        await guest(`${lifecycle(target.id)}${suffix}`, options),
        401,
        { code: "UNAUTHENTICATED" }
      )
      await expectJson(
        await outsider(`${lifecycle(target.id)}${suffix}`, options),
        404,
        { code: "NOT_FOUND" }
      )
      await expectJson(
        await outsider(`${lifecycle("unknown")}${suffix}`, options),
        404,
        { code: "NOT_FOUND" }
      )
    }
    const login = await send(stale, "/api/auth/sign-in/email", {
      email: "lifecycle.stale@example.test",
      password: fixture.password
    })
    expect(login.status).toBe(200)
    await login.body?.cancel()
    await expectSelection(stale, null, [preserved])
    await expectSelection(owner, target, [target])
    await expectSelection(outsider, selected, [selected])
  } finally {
    await server.close()
  }
})

test("rejects noncanonical paths, cross-origin intent, request-supplied identity and raw provider routes", async () => {
  const server = await openServer()
  try {
    const owner = server.browser()
    await signup(owner, "lifecycle.owner")
    const target = await create(owner, "target")
    const active = await create(owner, "active")
    const path = lifecycle(target.id)
    const remove = `${path}/delete`
    for (const invalidPath of [
      base,
      `${path}/`,
      `${path}?`,
      `${path}?organizationId=${active.id}`,
      lifecycle("%61"),
      lifecycle("a".repeat(129)),
      `${path}/delete/extra`
    ]) {
      await expectJson(await owner(invalidPath), 404, { code: "NOT_FOUND" })
    }
    for (const invalidPath of [
      path,
      `${remove}/`,
      `${remove}?`,
      `${path}/%64elete`,
      `${path}/destroy`
    ]) {
      await expectJson(await owner(invalidPath, post), 404, {
        code: "NOT_FOUND"
      })
    }
    await expectJson(await owner(remove), 404, { code: "NOT_FOUND" })
    await expectJson(await owner(remove, { ...post, method: "PUT" }), 404, {
      code: "NOT_FOUND"
    })
    for (const options of [
      { ...post, omitOrigin: true },
      { ...post, headers: { Origin: "http://127.0.0.1:1" } },
      { ...post, headers: { "Sec-Fetch-Site": "cross-site" } },
      { ...post, headers: { "Sec-Fetch-Site": "same-site" } }
    ]) {
      await expectJson(await owner(remove, options), 403, { code: "FORBIDDEN" })
    }
    for (const options of [
      { raw: "" },
      { raw: "{" },
      { raw: "null" },
      { raw: "[]" },
      { raw: `${" ".repeat(4096)}{}` },
      { raw: JSON.stringify({ organizationId: active.id }) },
      { raw: JSON.stringify({ userId: "claimed" }) },
      { ...post, headers: { "Content-Type": "text/plain" } }
    ]) {
      await expectJson(await owner(remove, options), 400, {
        code: "INVALID_INPUT"
      })
    }
    for (const command of ["delete", "leave", "has-permission"]) {
      const response = await send(owner, `/api/auth/organization/${command}`, {
        organizationId: target.id
      })
      expectPrivate(response, 404)
      expect(await response.text()).toBe("")
    }
    await expectSelection(owner, active, [target, active])
    await expectJson(await owner(path), 200, {
      organizationId: target.id,
      canDelete: true
    })
  } finally {
    await server.close()
  }
})

test.each([
  ["delete", null, null],
  ["delete", { id: "another" }, null],
  ["leave", null, null],
  ["leave", null, { organizationId: "another", userId: "actor" }],
  ["leave", null, { organizationId: "opened", userId: "another-user" }]
] as const)(
  "never confirms or retries %s on an unmatched receipt (%j, %j)",
  async (action, deleted, left) => {
    const dispatched: string[] = []
    const handle = createFixtureOrganizationLifecycle({
      disableOrganizationDeletion: false,
      readSession: () =>
        Promise.resolve({
          session: { userId: "actor" },
          user: { id: "actor" }
        }),
      provider: {
        listOrganizations: () => Promise.resolve([{ id: "opened" }]),
        hasPermission: () => Promise.resolve({ success: true }),
        deleteOrganization: ({ body }) => {
          dispatched.push(`delete:${body.organizationId}`)
          return Promise.resolve(deleted)
        },
        leaveOrganization: ({ body }) => {
          dispatched.push(`leave:${body.organizationId}`)
          return Promise.resolve(left)
        }
      }
    })
    const response = await handle(
      new Request(`http://127.0.0.1${lifecycle("opened")}/${action}`, {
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
    expect(response.status).toBe(503)
    expect(await response.json()).toStrictEqual({ code: "UNAVAILABLE" })
    expect(dispatched).toStrictEqual([`${action}:opened`])
  }
)
