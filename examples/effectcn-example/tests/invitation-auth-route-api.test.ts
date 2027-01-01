import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"
import { startExampleSite } from "../server/run.ts"
import { availablePort } from "./fixtures/account-settings-port.ts"

const settings = "/api/auth/organization-settings"
const inbox = `${settings}/user-invitations`
const appDocument =
  '<!doctype html><html><head></head><body><main id="app"></main></body></html>'

function browser(origin: string) {
  let cookie = ""
  return async (
    path: string,
    {
      body,
      method,
      crossSite
    }: {
      readonly body?: unknown
      readonly method?: string
      readonly crossSite?: boolean
    } = {}
  ) => {
    const response = await fetch(`${origin}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      redirect: "manual",
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(crossSite && { "Sec-Fetch-Site": "cross-site" }),
        ...(body !== undefined && {
          Origin: origin,
          "Content-Type": "application/json"
        })
      },
      ...(body !== undefined && { body: JSON.stringify(body) })
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length > 0)
      cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ")
    return response
  }
}

type Browser = ReturnType<typeof browser>

async function register(call: Browser, username: string) {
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
  const sent = await call("/api/auth/email-otp/send-verification-otp", {
    body: { email, type: "email-verification" }
  })
  expect(sent.status).toBe(200)
  await sent.body?.cancel()
  const confirmed = await call("/api/auth/email-otp/verify-email", {
    body: { email, otp: takeOtp() }
  })
  expect(confirmed.status).toBe(200)
  await confirmed.body?.cancel()
}

async function privatePage(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
  expect(response.headers.has("Set-Cookie")).toBe(false)
  return response.text()
}

test("Vite forwards only the configured private auth route and keeps clean public navigation", async () => {
  const cache = await mkdtemp(join(tmpdir(), "effectcn-invitation-vite-"))
  try {
    const example = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      viteCacheDir: cache,
      enableOrganizationSettings: true,
      organizationOptions: {
        viewPaths: { auth: { acceptInvitation: "join-team" } }
      }
    })
    try {
      const guest = browser(example.origin)
      const redirected = await guest(
        "/auth/join-team?invitationId=synthetic-id"
      )
      expect(await privatePage(redirected, 303)).toBe("")
      const signIn = redirected.headers.get("Location")
      if (!signIn) throw new Error("Invitation sign-in was not returned")
      const html = await privatePage(await guest(signIn), 200)
      expect(html).toContain("data-organization-options=")
      expect(html).not.toContain("synthetic-id")
      expect(html).not.toContain("effect-ui-kit-example-public-navigation")
      const clean = await guest("/auth/sign-in")
      expect(clean.status).toBe(200)
      expect(await clean.text()).toContain(
        "effect-ui-kit-example-public-navigation"
      )
      const legacy = await guest("/auth/accept-invitation?invitationId=a")
      expect(legacy.status).toBe(404)
      expect(await legacy.text()).toBe("")
      expect(
        await privatePage(
          await guest("/auth/join-team?invitationId=a&other=b"),
          404
        )
      ).toBe("")
    } finally {
      await example.close()
    }
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
})

test.each([undefined, "join-team"])(
  "admits exactly the configured invitation route (%s), without answering it",
  async (segment) => {
    let capturedOtp: string | undefined
    const takeOtp = () => {
      const otp = capturedOtp
      capturedOtp = undefined
      if (!otp) throw new Error("Verification OTP was not delivered")
      return otp
    }
    const example = await startExample({
      port: 0,
      database: "fixture",
      enableOrganizationSettings: true,
      ...(segment && {
        organizationOptions: {
          viewPaths: {
            auth: { acceptInvitation: segment },
            settings: { organizations: "workspaces" }
          }
        }
      }),
      captureVerificationOtp: (otp) => {
        capturedOtp = otp
      },
      renderOrganizationDocument: () => Promise.resolve(appDocument)
    })
    try {
      const guest = browser(example.origin)
      const path = `/auth/${segment ?? "accept-invitation"}`
      const target = `${path}?invitationId=not-found`
      const anonymous = await guest(target)
      expect(await privatePage(anonymous, 303)).toBe("")
      const signIn = `/auth/sign-in?${new URLSearchParams({ returnTo: target })}`
      expect(anonymous.headers.get("Location")).toBe(signIn)
      const signInPage = await privatePage(await guest(signIn), 200)
      expect(signInPage).not.toContain("not-found")
      expect(signInPage).not.toContain(
        "effect-ui-kit-example-public-navigation"
      )
      for (const invalid of [
        path,
        `${path}?invitationId=`,
        `${path}?invitationId=a&invitationId=b`,
        `${path}?invitationId=a&other=b`,
        `${path}/?invitationId=a`,
        `${path}?invitationId=%61`
      ]) {
        const response = await guest(invalid)
        expect(await privatePage(response, 404)).toBe("")
        expect(response.headers.has("Location")).toBe(false)
      }
      expect(
        await privatePage(await guest(target, { method: "POST" }), 404)
      ).toBe("")
      expect(
        await privatePage(await guest(target, { crossSite: true }), 404)
      ).toBe("")
      const wrong = segment ? "accept-invitation" : "join-team"
      const unknown = await guest(`/auth/${wrong}?invitationId=a`)
      expect(unknown.status).toBe(404)
      expect(await unknown.text()).toBe("")

      const owner = browser(example.origin)
      const recipient = browser(example.origin)
      const outsider = browser(example.origin)
      await register(owner, "invite.owner")
      const email = await register(recipient, "invite.target")
      const outsiderEmail = await register(outsider, "invite.outsider")
      await verify(outsider, { email: outsiderEmail, takeOtp })
      const created = await owner(settings, {
        body: { action: "create", name: "North Studio", slug: "north-studio" }
      })
      expect(created.status).toBe(200)
      const organization = (await created.json()) as {
        readonly activeOrganizationId: string
      }
      const sent = await owner(
        `${settings}/people/${organization.activeOrganizationId}`,
        { body: { email } }
      )
      expect(sent.status).toBe(200)
      const { invitation } = (await sent.json()) as {
        readonly invitation: { readonly id: string }
      }
      const invitationUrl = `${path}?invitationId=${invitation.id}`
      expect(await privatePage(await recipient(invitationUrl), 404)).toBe("")
      expect(await privatePage(await outsider(invitationUrl), 404)).toBe("")
      await verify(recipient, { email, takeOtp })
      const before = await recipient(inbox)
      expect(before.status).toBe(200)
      const pending: unknown = await before.json()
      expect(pending).toStrictEqual({
        invitations: [expect.objectContaining({ id: invitation.id })]
      })
      const html = await privatePage(await recipient(invitationUrl), 200)
      expect(html).toContain('data-organization-invitation="true"')
      expect(html).not.toContain(invitation.id)
      expect(html).not.toContain(email)
      const after = await recipient(inbox)
      expect(after.status).toBe(200)
      expect(await after.json()).toStrictEqual(pending)
      const memberships = await recipient(settings)
      expect(memberships.status).toBe(200)
      expect(await memberships.json()).toStrictEqual({
        organizations: [],
        activeOrganizationId: null
      })
      const inboxPage = await recipient(
        segment ? "/settings/workspaces" : "/settings/organizations"
      )
      expect(inboxPage.status).toBe(200)
      await inboxPage.body?.cancel()
    } finally {
      await example.close()
    }
  }
)
