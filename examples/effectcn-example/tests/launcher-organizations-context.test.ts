import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { expect, it } from "vitest"
import { launcherContext } from "../server/launcher-context.ts"
import { launcherOrganizations } from "../server/launcher-organizations.ts"
import { neonOptions } from "../server/neon-auth.ts"
import { resolveOrganizationRoutes } from "../src/organization-route-config.ts"

const origin = "http://localhost:3100"
const root = "/api/auth/organization-settings"
const html = '<main id="app" data-organization-settings="true"></main>'
const routes = resolveOrganizationRoutes({ teamsEnabled: true })

function site() {
  let otp = ""
  const auth = betterAuth({
    ...neonOptions({}, ({ text }) => {
      otp = /\d{6}/u.exec(text)?.[0] ?? ""
      return Promise.resolve()
    }),
    baseURL: origin,
    secret: "offline-only-synthetic-example-secret",
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      organization: [],
      member: [],
      invitation: [],
      team: [],
      teamMember: []
    })
  })

  return async function actor(name: string) {
    const email = `${name}@example.test`
    let cookie = ""
    function request(path: string, body?: object) {
      return new Request(origin + path, {
        headers: { cookie, origin, "content-type": "application/json" },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      })
    }
    async function post(path: string, body: object) {
      const reply = await auth.handler(request(`/api/auth/${path}`, body))
      expect(reply.status).toBe(200)
      return reply
    }
    const signup = await post("sign-up/email", {
      name,
      email,
      password: "local-example-pass"
    })
    cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ")

    async function settings<T = unknown>(suffix = "", body?: object) {
      const reply = await launcherOrganizations(
        request(root + suffix, body),
        auth.handler
      )
      if (!reply?.ok) throw new Error(`Settings failed: ${suffix}`)
      const value: T = await reply.json()
      return value
    }

    return {
      email,
      settings,
      async verify() {
        await post("email-otp/send-verification-otp", {
          email,
          type: "email-verification"
        })
        await post("email-otp/verify-email", { email, otp })
      },
      async create(slug: string) {
        const snapshot = await settings<{ activeOrganizationId: string }>("", {
          action: "create",
          name: `${slug} & "co"`,
          slug
        })
        return snapshot.activeOrganizationId
      },
      async page(path: string) {
        const methods: string[] = []
        const result = await launcherContext(
          request(path),
          (input) => {
            methods.push(input.method)
            return auth.handler(input)
          },
          html
        )
        expect(methods.every((method) => method === "GET")).toBe(true)
        return result
      }
    }
  }
}

it("hydrates only the requested membership without switching the active tenant", async () => {
  const actor = site()
  const owner = await actor("owner")
  const foreign = await actor("foreign")
  const id = await owner.create("first")
  const activeOrganizationId = await owner.create("second")
  await foreign.create("other")
  const before = await owner.settings()
  expect(before).toMatchObject({ activeOrganizationId })
  for (const page of ["settings", "people", "teams"] as const) {
    const path = routes.href("first", page)
    const rendered = await owner.page(path)
    const encoded = /data-organization-context="([^"]+)"/u.exec(
      rendered ?? ""
    )?.[1]
    expect(JSON.parse(decodeURIComponent(encoded ?? "null"))).toStrictEqual({
      id,
      slug: "first",
      name: 'first & "co"'
    })
    expect(await foreign.page(path)).toBeUndefined()
  }
  expect(await owner.settings()).toStrictEqual(before)
})

it("admits only the verified pending recipient and never resolves an invitation during navigation", async () => {
  const actor = site()
  const owner = await actor("owner")
  const recipient = await actor("recipient")
  const id = await owner.create("org")
  const { invitation } = await owner.settings<{ invitation: { id: string } }>(
    `/people/${id}`,
    { email: recipient.email }
  )
  const path = `${routes.acceptInvitationHref}?invitationId=${invitation.id}`
  expect(await recipient.page(path)).toBeUndefined()
  await owner.verify()
  expect(await owner.page(path)).toBeUndefined()
  await recipient.verify()
  const before = await recipient.settings("/user-invitations")
  expect(await recipient.page(`${path}&extra=1`)).toBeUndefined()
  expect(await recipient.page(path)).toBe(
    '<main id="app" data-organization-invitation="true" data-organization-settings="true"></main>'
  )
  expect(await recipient.settings("/user-invitations")).toStrictEqual(before)
  expect(await recipient.settings()).toMatchObject({ organizations: [] })
  await recipient.settings("/user-invitations/reject", {
    invitationId: invitation.id
  })
  expect(await recipient.page(path)).toBeUndefined()
})
