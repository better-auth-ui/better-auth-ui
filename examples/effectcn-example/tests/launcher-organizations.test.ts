import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { expect, it } from "vitest"
import { launcherOrganizations } from "../server/launcher-organizations.ts"
import { neonOptions } from "../server/neon-auth.ts"

const origin = "http://localhost:3100"
const root = "/api/auth/organization-settings"
const keys = "/api/auth/security-settings/organization-api-keys"

function site() {
  let otp = ""
  const auth = betterAuth({
    ...neonOptions({}, ({ text }) => {
      otp = /\d{6}/u.exec(text)?.[0] ?? ""
      return Promise.resolve()
    }),
    secret: "offline-only-synthetic-example-secret",
    baseURL: origin,
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      organization: [],
      member: [],
      invitation: [],
      team: [],
      teamMember: [],
      apikey: []
    })
  })

  return async function actor(name: string) {
    const email = `${name}@example.test`
    let cookie = ""
    function request(path: string, body?: object) {
      return new Request(origin + path, {
        headers: { origin, cookie, "content-type": "application/json" },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      })
    }
    const signup = await auth.handler(
      request("/api/auth/sign-up/email", {
        name,
        email,
        password: "local-example-pass"
      })
    )
    expect(signup.status).toBe(200)
    cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ")

    async function call<T = unknown>(
      path: string,
      body?: object,
      status = 200
    ) {
      const response = await launcherOrganizations(
        request(path, body),
        auth.handler
      )
      if (!response) throw new Error(`Unmanaged route: ${path}`)
      const value: T = await response.json()
      expect(response.status, path).toBe(status)
      expect(response.headers.get("cache-control")).toBe("no-store")
      return value
    }

    return {
      email,
      call,
      async verify() {
        const send = await auth.handler(
          request("/api/auth/email-otp/send-verification-otp", {
            email,
            type: "email-verification"
          })
        )
        expect(send.status).toBe(200)
        const verified = await auth.handler(
          request("/api/auth/email-otp/verify-email", { email, otp })
        )
        expect(verified.status).toBe(200)
      },
      create: async (slug: string) => {
        const result = await call<{ activeOrganizationId: string }>(root, {
          action: "create",
          slug,
          name: slug
        })
        expect(result.activeOrganizationId).toStrictEqual(expect.any(String))
        return result.activeOrganizationId
      }
    }
  }
}

it("leaves unrelated and team paths to their owners and requires a session", async () => {
  for (const path of ["/api/auth/get-session", `${root}/teams/example`]) {
    expect(
      await launcherOrganizations(new Request(origin + path), () =>
        Promise.reject(new Error("unexpected dispatch"))
      )
    ).toBeUndefined()
  }
  expect(
    (
      await launcherOrganizations(new Request(origin + root), () =>
        Promise.reject(new Error("unexpected dispatch"))
      )
    )?.status
  ).toBe(401)
})

it("checks membership independently of active organization and preserves the active selection on denial", async () => {
  const actor = site()
  const { call, create } = await actor("owner")
  const other = await actor("other")
  await call(`${root}/check-slug`, { slug: "alpha" })
  const id = await create("alpha")
  await create("beta")
  expect(
    await call(root, { action: "switch", organizationId: id })
  ).toMatchObject({ activeOrganizationId: id })
  await call(
    root,
    { action: "switch", organizationId: await other.create("foreign") },
    404
  )
  expect(await call(root)).toMatchObject({ activeOrganizationId: id })
  const profile = `${root}/profile/${id}`
  await other.call(profile, { action: "update", name: "stolen" }, 404)
  expect(await call(profile)).toMatchObject({ name: "alpha", canUpdate: true })
  expect(await call(profile, { action: "update", name: "new" })).toMatchObject({
    name: "new"
  })
  await call(`${root}/lifecycle/${id}/delete`, {})
  expect(
    (await call<{ organizations: unknown[] }>(root)).organizations
  ).toHaveLength(1)
})

it("scopes pending invitations, recipient verification, permissions, member roles and removal", async () => {
  const actor = site()
  const owner = await actor("owner")
  const member = await actor("guest")
  const id = await owner.create("alpha")
  const people = `${root}/people/${id}`
  const inbox = `${root}/user-invitations`
  const { invitation } = await owner.call<{ invitation: { id: string } }>(
    people,
    {
      email: member.email,
      selectedRole: "member"
    }
  )
  const target = { invitationId: invitation.id }
  await member.call(inbox, undefined, 403)
  await member.verify()
  expect(
    (await member.call<{ invitations: unknown[] }>(inbox)).invitations
  ).toMatchObject([{ id: invitation.id, organizationName: "alpha" }])
  const other = `${root}/people/${await owner.create("other")}`
  await owner.call(`${other}/resend-invitation`, target, 404)
  await owner.call(`${other}/cancel-invitation`, target, 404)
  expect(await owner.call(people)).toMatchObject({
    invitations: [{ id: invitation.id, canResend: true }]
  })
  expect(await owner.call(`${people}/resend-invitation`, target)).toMatchObject(
    { ...target, delivery: "not-confirmed" }
  )
  await member.call(`${inbox}/accept`, target)
  await member.call(people, { email: "another@example.test" }, 403)
  const roster = await member.call<{
    canInvite: boolean
    viewerMembership: { id: string }
  }>(people)
  expect(roster.canInvite).toBe(false)
  await member.call(`${root}/lifecycle/${id}/delete`, {}, 403)
  await member.call(
    `${keys}/${id}`,
    { action: "create", name: "not-allowed", expiration: "never" },
    403
  )
  const memberId = roster.viewerMembership.id
  await owner.call(
    `${other}/member-roles/${memberId}`,
    { roles: ["admin"] },
    404
  )
  await owner.call(`${people}/member-roles/${memberId}`, { roles: ["admin"] })
  expect(await member.call(people)).toMatchObject({ canInvite: true })
  await owner.call(`${people}/remove-member/${memberId}`, {})
  await member.call(`${root}/profile/${id}`, undefined, 404)
})

it("honors rejection, cancellation and voluntary departure", async () => {
  const actor = site()
  const owner = await actor("owner")
  const recipient = await actor("recipient")
  await recipient.verify()
  const id = await owner.create("alpha")
  const people = `${root}/people/${id}`
  const inbox = `${root}/user-invitations`
  async function invite() {
    const { invitation } = await owner.call<{ invitation: { id: string } }>(
      people,
      { email: recipient.email }
    )
    return { invitationId: invitation.id }
  }
  await recipient.call(`${inbox}/reject`, await invite())
  await owner.call(`${people}/cancel-invitation`, await invite())
  expect(await recipient.call(inbox)).toMatchObject({ invitations: [] })
  await recipient.call(`${inbox}/accept`, await invite())
  await recipient.call(`${root}/lifecycle/${id}/leave`, {})
  expect(await recipient.call(root)).toMatchObject({ organizations: [] })
})

it("returns an organization key once and rejects a different owned tenant for updates", async () => {
  const actor = site()
  const { call, create } = await actor("owner")
  const path = `${keys}/${await create("alpha")}`
  const other = `${keys}/${await create("beta")}`
  expect(await call(`${path}/access`)).toMatchObject({
    read: true,
    create: true
  })
  const { key } = await call<{ key: string }>(
    path,
    { action: "create", name: "test-key", expiration: "never" },
    201
  )
  expect(key).toStrictEqual(expect.any(String))
  const { rows } = await call<{ rows: [{ id: string }] }>(path)
  expect(JSON.stringify(rows)).not.toContain(key)
  const id = rows[0].id
  await call(other, { action: "delete", id }, 403)
  await call(path, { action: "rename", id, name: "renamed" })
  expect(await call(path)).toMatchObject({ rows: [{ name: "renamed" }] })
  await call(path, { action: "delete", id })
  expect(await call(path)).toMatchObject({ rows: [] })
})
