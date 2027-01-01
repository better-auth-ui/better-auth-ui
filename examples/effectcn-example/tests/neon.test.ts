import { getSchema } from "better-auth/db"
import { getTableColumns, getTableName } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import * as database from "../server/database.ts"

vi.mock("../server/database.ts", async (original) => {
  const { memoryAdapter } = await import("better-auth/adapters/memory")
  return {
    ...(await original<typeof database>()),
    openNeon: () =>
      memoryAdapter({
        user: [],
        account: [],
        session: [],
        verification: [],
        member: [],
        organization: [],
        invitation: []
      })
  }
})

it("keeps anonymous return paths and renders private settings only for the session owner", async () => {
  const { startExample, fixture } = await import("../server/example.ts")
  vi.stubEnv("BETTER_AUTH_SECRET", "offline-only-synthetic-example-secret")
  const site = await startExample({ database: "neon", port: 0 })
  try {
    const signup = await fetch(`${site.origin}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: site.origin, "content-type": "application/json" },
      body: JSON.stringify({ ...fixture, username: "example.owner" })
    })
    expect(signup.status).toBe(200)
    const cookie = signup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ")
    const invitation = "/auth/accept-invitation?invitationId=sample"
    const guestInvite = await fetch(site.origin + invitation, {
      redirect: "manual"
    })
    expect(guestInvite.status).toBe(303)
    expect(guestInvite.headers.get("location")).toBe(
      `/auth/sign-in?redirectTo=${encodeURIComponent(invitation)}`
    )
    for (const path of [
      invitation,
      "/organization/@foreign/people",
      "/organization/@foreign/teams"
    ]) {
      const denied = await fetch(site.origin + path, {
        headers: { cookie },
        redirect: "manual"
      })
      expect(denied.status, path).toBe(404)
      expect(denied.headers.get("cache-control")).toBe("no-store")
    }
    const resource = new URL("/api/auth/account-settings", site.origin)
    const update = async (origin: string) =>
      fetch(new URL(`${resource.pathname}/profile`, site.origin), {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ name: "Synthetic owner" })
      })
    const readProfile = async () => {
      const result = await fetch(resource, { headers: { cookie } })
      expect(result.status).toBe(200)
      expect(result.headers.get("cache-control")).toBe("no-store")
      const data: unknown = await result.json()
      return data
    }
    expect(await readProfile()).toMatchObject({
      profile: { name: fixture.name }
    })
    expect((await update("https://foreign.invalid")).status).toBe(403)
    expect(await readProfile()).toMatchObject({
      profile: { name: fixture.name }
    })
    expect((await update(site.origin)).status).toBe(200)
    expect(await readProfile()).toMatchObject({
      profile: { name: "Synthetic owner" }
    })
    for (const path of [
      "/settings/account",
      "/settings/security",
      "/settings/organizations"
    ]) {
      const target = new URL(path, site.origin)
      const guest = await fetch(target, { redirect: "manual" })
      expect(guest.status, path).toBe(303)
      expect(guest.headers.get("location")).toBe(
        `/auth/sign-in?redirectTo=${encodeURIComponent(path)}`
      )
      expect(guest.headers.get("cache-control")).toBe("no-store")
      const response = await fetch(target, {
        headers: { cookie },
        redirect: "manual"
      })
      expect(response.status, path).toBe(200)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(response.headers.get("referrer-policy")).toBe("no-referrer")
      const html = await response.text()
      const encoded = /data-account-profile="([^"]+)"/u.exec(html)?.[1]
      expect(JSON.parse(decodeURIComponent(encoded ?? "null"))).toStrictEqual({
        name: "Synthetic owner",
        email: fixture.email,
        username: "example.owner",
        displayUsername: "example.owner"
      })
      expect(html).toContain("data-multi-session-plugin=")
      expect(html).not.toContain("fixture-continuation")
    }
  } finally {
    await site.close()
    vi.unstubAllEnvs()
  }
})

type Send = (message: {
  to: string
  subject: string
  text: string
  html: string
}) => Promise<void>
const sendMail = vi.hoisted(() => vi.fn<Send>().mockResolvedValue(undefined))

vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail }) }
}))

it("admits Better Auth without the seeded account or disposable endpoints", async () => {
  const { startExample, fixture } = await import("../server/example.ts")
  vi.stubEnv("BETTER_AUTH_SECRET", "offline-only-synthetic-example-secret")
  for (const name of [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "MAIL_FROM",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET"
  ]) {
    vi.stubEnv(name, undefined)
  }
  const site = await startExample({ database: "neon", port: 0 })
  try {
    const post = (path: string, body: unknown) =>
      fetch(`${site.origin}/api/auth/${path}`, {
        method: "POST",
        headers: { origin: site.origin, "content-type": "application/json" },
        body: JSON.stringify(body)
      })
    for (const path of [
      "sign-in",
      "sign-up",
      "sign-out",
      "redirect",
      "callback",
      "error",
      "email-otp",
      "verify-email",
      "forgot-password",
      "reset-password",
      "reset-link-sent",
      "magic-link",
      "magic-link-sent"
    ]) {
      const response = await fetch(
        `${site.origin}/auth/${path}?redirectTo=%2Fsettings%2Fsecurity`
      )
      expect(response.status, path).toBe(200)
      expect(response.headers.get("cache-control")).toBe("no-store")
      const html = await response.text()
      expect(html).toContain('data-example-launcher="true"')
      expect(html).not.toContain("fixture-continuation")
    }
    const challenge = await fetch(`${site.origin}/auth/two-factor`, {
      redirect: "manual"
    })
    expect(challenge.status).toBe(303)
    expect(challenge.headers.get("location")).toBe("/auth/sign-in")
    expect((await fetch(`${site.origin}/auth/unknown`)).status).toBe(404)
    expect((await post("sign-in/email", fixture)).status).toBe(401)
    const settings = await fetch(`${site.origin}/api/auth/account-settings`)
    expect(settings.status).toBe(404)
    expect((await post("account-settings/profile", {})).status).toBe(404)
    expect((await post("sign-in/anonymous", {})).status).toBe(404)
    expect((await post("sign-up/email", fixture)).status).toBe(200)
    const code = await post("email-otp/send-verification-otp", {
      email: fixture.email,
      type: "sign-in"
    })
    expect(code.status).toBe(200)
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: fixture.email,
        subject: "Your sign-in code",
        html: expect.stringContaining("This code expires in 5 minutes.")
      })
    )
    const response = await post("sign-in/magic-link", { email: fixture.email })
    expect(response.status).toBe(200)
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: fixture.email,
        subject: "Sign in to Better Auth UI",
        html: expect.stringContaining("magic-link/verify")
      })
    )
  } finally {
    vi.unstubAllEnvs()
    await site.close()
  }
})

const target = {
  DATABASE_URL: "postgres://offline.neon.tech/example",
  NEON_APPROVED_HOST: "offline.neon.tech",
  NEON_APPROVED_DATABASE: "example"
}

it("still requires explicit matching host and database approval", () => {
  expect(database.verifyNeonTarget(target)).toBe(target.DATABASE_URL)
  for (const change of [
    { NEON_APPROVED_HOST: "other.neon.tech" },
    { NEON_APPROVED_DATABASE: "other" },
    { DATABASE_URL: "postgres://offline.neon.tech/other" }
  ]) {
    expect(() => database.verifyNeonTarget({ ...target, ...change })).toThrow(
      "DATABASE_URL does not match the explicitly approved Neon host and database."
    )
  }
})

it("checks physical table names and every enabled provider field before use", async () => {
  const schema = database.neonSchema
  const columns = Object.values(schema).flatMap((table) =>
    Object.values<{ name: string }>(getTableColumns(table)).map((column) => ({
      table_name: getTableName(table),
      column_name: column.name
    }))
  )
  expect(() => {
    database.verifyNeonColumns(columns)
  }).not.toThrow()
  for (const table of ["team_members", "two_factors", "teams", "apikeys"]) {
    expect(() => {
      database.verifyNeonColumns(
        columns.filter((row) => row.table_name !== table)
      )
    }).toThrow(`${table}.id`)
  }

  const { neonOptions } = await import("../server/neon-auth.ts")
  const options = neonOptions({}, vi.fn())
  for (const [model, { fields }] of Object.entries(getSchema(options))) {
    const entry = Object.entries(schema).find(([key]) => key === `${model}s`)
    expect(entry, model).toBeDefined()
    if (!entry) throw new Error(model)
    expect(Object.keys(getTableColumns(entry[1]))).toStrictEqual(
      expect.arrayContaining(["id", ...Object.keys(fields)])
    )
  }
})

it("uses the Shadcn plugin set and sends branded messages only through the supplied transport", async () => {
  const { neonOptions } = await import("../server/neon-auth.ts")
  const send = vi.fn<Send>().mockResolvedValue(undefined)
  const options = neonOptions({}, send)
  expect(options.plugins.map((plugin) => plugin.id)).toStrictEqual([
    "multi-session",
    "two-factor",
    "email-otp",
    "passkey",
    "username",
    "api-key",
    "organization",
    "magic-link"
  ])
  expect(options.user.deleteUser.enabled).toBe(true)
  expect(options.session.cookieCache.enabled).toBe(false)
  expect(send).not.toHaveBeenCalled()
  const email = "synthetic@example.invalid"
  const url = "http://localhost:3100/auth/reset-password?token=synthetic"
  await options.emailAndPassword.sendResetPassword({ user: { email }, url })
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      to: email,
      subject: "Reset your password",
      text: `Click the link to reset your password: ${url}`,
      html: expect.stringContaining(url)
    })
  )
})
