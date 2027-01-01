import { randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { organization, createAccessControl } from "better-auth/plugins"
import {
  defaultStatements,
  ownerAc
} from "better-auth/plugins/organization/access"
import {
  organizationKeyScope,
  organizationKeyPath,
  hasOrganizationKeyMethods
} from "../server/organization-api-key-settings.ts"
import {
  handleFixturePersonalApiKeys,
  personalApiKeyPlugin,
  personalApiKeyDisabledPaths
} from "../server/security-personal-keys.ts"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example.ts"

test("a member with only apiKey:read can list but cannot issue, rename or delete through the settings route", async () => {
  const database = new DatabaseSync(":memory:")
  const origin = "http://127.0.0.1:3098"
  try {
    const ac = createAccessControl({
      ...defaultStatements,
      apiKey: ["read", "create", "update", "delete"] as const
    })
    const options = {
      database,
      baseURL: origin,
      secret: randomBytes(32).toString("hex"),
      logger: { disabled: true },
      emailAndPassword: { enabled: true },
      plugins: [
        personalApiKeyPlugin(),
        organization({
          ac,
          roles: { owner: ownerAc, reader: ac.newRole({ apiKey: ["read"] }) }
        })
      ],
      disabledPaths: [...personalApiKeyDisabledPaths]
    }
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    const auth = betterAuth(options)
    const account = async (label: string) => {
      const response = await auth.api.signUpEmail({
        asResponse: true,
        body: {
          email: `${label}@example.test`,
          name: label,
          password: fixture.password
        }
      })
      expect(response.status).toBe(200)
      const cookie = response.headers.getSetCookie()[0]?.split(";", 1)[0]
      if (!cookie) throw new Error("Expected fixture session")
      const { user } = (await response.json()) as { user: { id: string } }
      return {
        id: user.id,
        headers: new Headers({
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json"
        })
      }
    }
    const owner = await account("owner")
    const reader = await account("reader")
    const org = await auth.api.createOrganization({
      headers: owner.headers,
      body: { name: "Fixture", slug: "fixture" }
    })
    await auth.api.addMember({
      headers: owner.headers,
      body: { userId: reader.id, organizationId: org.id, role: "reader" }
    })
    const path = `${organizationKeyPath}/${org.id}`
    const call = (headers: Headers, body?: object, access = false) => {
      const target = access ? `${path}/access` : path
      if (!hasOrganizationKeyMethods(auth.api))
        throw new Error("Missing organization provider")
      const scope = organizationKeyScope(target, auth.api)
      if (!scope) throw new Error("Missing organization scope")
      return handleFixturePersonalApiKeys(
        new Request(origin + target, {
          headers,
          method: body ? "POST" : "GET",
          ...(body && { body: JSON.stringify(body) })
        }),
        {
          requestOrigin: origin,
          authOrigin: origin,
          target,
          auth: auth.api,
          organization: scope,
          readSession: (sessionHeaders) =>
            auth.api.getSession({
              headers: sessionHeaders,
              query: { disableCookieCache: true, disableRefresh: true }
            })
        }
      )
    }
    const access = await call(reader.headers, undefined, true)
    expect(access.status).toBe(200)
    expect(await access.json()).toMatchObject({
      read: true,
      create: false,
      update: false,
      delete: false
    })
    const create = { action: "create", expiration: "30", name: "Original" }
    const issued = await call(owner.headers, create)
    expect(issued.status).toBe(201)
    await issued.body?.cancel()
    const list = async () => {
      const response = await call(reader.headers)
      expect(response.status).toBe(200)
      const { rows } = (await response.json()) as {
        rows: { id: string; name: string }[]
      }
      expect(rows).toHaveLength(1)
      const [row] = rows
      if (!row) throw new Error("Missing fixture row")
      return row
    }
    const { id } = await list()
    for (const body of [
      create,
      { action: "rename", id, name: "Modified" },
      { action: "delete", id }
    ])
      expect((await call(reader.headers, body)).status).toBe(403)
    expect((await list()).name).toBe("Original")
  } finally {
    database.close()
  }
})

async function exampleMain() {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("../src/main.ts", import.meta.url)),
        formats: ["es"]
      },
      rolldownOptions: { output: { codeSplitting: false } }
    }
  })
  const built = Array.isArray(result) ? result[0] : result
  if (!built || !("output" in built)) throw new Error("Missing example bundle")
  const entry = built.output.find(
    (asset) => asset.type === "chunk" && asset.isEntry
  )
  if (entry?.type !== "chunk") throw new Error("Missing example main")
  return entry.code
}

const shell = () =>
  Promise.resolve(
    '<!DOCTYPE html><html><head></head><body><main id="app"></main><script type="module" src="/key-example.js"></script></body></html>'
  )

test("real settings mounts use masked fixture routes, switch organizations without previous rows and do not read denied views", async () => {
  const script = await exampleMain()
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    enableSecuritySettings: true,
    renderOrganizationDocument: shell,
    renderSecurityDocument: shell
  })
  try {
    const browserInstance = await chromium.launch(
      existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {}
    )
    try {
      const page = await browserInstance.newPage({ baseURL: server.origin })
      page.setDefaultTimeout(5000)
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url())
        if (url.origin !== server.origin) return route.abort()
        return url.pathname === "/key-example.js"
          ? route.fulfill({
              contentType: "application/javascript",
              body: script
            })
          : route.continue()
      })
      let listReads = 0
      page.on("request", (req) => {
        if (
          req.method() === "GET" &&
          /\/organization-api-keys\/[^/]+$/u.test(new URL(req.url()).pathname)
        )
          listReads++
      })
      const post = (path: string, data: object) =>
        page.request.post(path, { data, headers: { Origin: server.origin } })
      const signup = async (username: string) => {
        expect(
          (
            await post("/api/auth/sign-up/email", {
              username,
              email: `${username}@example.test`,
              name: username,
              password: fixture.password
            })
          ).status()
        ).toBe(200)
      }
      await signup("view.owner")
      for (const slug of ["north", "south"])
        expect(
          (
            await post("/api/auth/organization-settings", {
              action: "create",
              slug,
              name: slug
            })
          ).status()
        ).toBe(200)
      const open = (slug: string) =>
        page.goto(`/organization/@${slug}/settings`)
      const empty = page.getByText("No API keys", { exact: true })
      const create = async (name: string) => {
        const createButtons = page.getByRole("button", {
          name: /^Create API key(?: No API keys)?$/u
        })
        expect(await createButtons.count()).toBe(2)
        await createButtons.last().click() // Create from the empty body, not the header.
        const dialog = page.getByRole("dialog", { name: "Create API key" })
        await dialog.getByLabel("Name").fill(name)
        await dialog.getByRole("button", { name: "Create API key" }).click()
        const reveal = page.getByRole("dialog", { name: "New API key" })
        await reveal.waitFor()
        expect(await reveal.getByLabel("Issued API key").count()).toBe(0)
        await reveal.getByRole("button", { name: "I've saved my key" }).click()
        await page.getByText(name, { exact: true }).waitFor()
      }
      await open("north")
      await empty.waitFor()
      await create("North token")
      await open("south")
      await empty.waitFor()
      expect(await page.getByText("North token", { exact: true }).count()).toBe(
        0
      )
      await page.goto("/settings/security")
      await empty.waitFor()
      await create("Personal token")
      await open("north")
      await page.getByText("North token", { exact: true }).waitFor()
      expect(
        await page.getByText("Personal token", { exact: true }).count()
      ).toBe(0)
      const before = listReads
      expect(before).toBeGreaterThan(0)
      await page.context().clearCookies()
      await open("north")
      expect(new URL(page.url()).pathname).toBe("/auth/sign-in")
      await signup("view.other")
      const [denial] = await Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/organization/@north/settings"
        ),
        open("north").catch((error: unknown) => {
          if (
            !(error instanceof Error) ||
            !error.message.includes("ERR_HTTP_RESPONSE_CODE_FAILURE")
          )
            throw error
        })
      ])
      expect(denial.status()).toBe(404)
      expect(listReads).toBe(before)
    } finally {
      await browserInstance.close()
    }
  } finally {
    await server.close()
  }
}, 60_000)

function browser(origin: string) {
  let cookie = ""
  return async (path: string, body?: object) => {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      headers: {
        Origin: origin,
        ...(cookie && { Cookie: cookie }),
        ...(body && { "Content-Type": "application/json" })
      },
      ...(body && { body: JSON.stringify(body) })
    })
    const issued = response.headers.getSetCookie()
    if (issued.length > 0)
      cookie = issued.map((value) => value.split(";", 1)[0]).join("; ")
    return response
  }
}

const readRows = async (response: Response) => {
  expect(response.status).toBe(200)
  const { rows } = (await response.json()) as {
    rows: { id: string; name: string; mask: string }[]
  }
  return rows
}

test("configured SQLite fixture isolates organization metadata and authorizes each key action", async () => {
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    enableSecuritySettings: true
  })
  try {
    const owner = browser(server.origin)
    const other = browser(server.origin)
    for (const [call, username] of [
      [owner, "key.owner"],
      [other, "key.other"]
    ] as const) {
      const registered = await call("/api/auth/sign-up/email", {
        username,
        name: username,
        email: `${username}@example.test`,
        password: fixture.password
      })
      expect(registered.status).toBe(200)
      await registered.body?.cancel()
    }
    const settings = async (slug: string) => {
      const created = await owner("/api/auth/organization-settings", {
        action: "create",
        slug,
        name: slug
      })
      expect(created.status).toBe(200)
      const { activeOrganizationId } = (await created.json()) as {
        activeOrganizationId: string
      }
      return `/api/auth/security-settings/organization-api-keys/${activeOrganizationId}`
    }
    const path = await settings("one")
    const second = await settings("two")
    expect((await browser(server.origin)(path)).status).toBe(401)
    const access = await owner(`${path}/access`)
    expect(access.status).toBe(200)
    expect(await access.json()).toMatchObject({
      read: true,
      create: true,
      update: true,
      delete: true
    })
    const create = { action: "create", name: "Fixture", expiration: "30" }
    const issued = await owner(path, create)
    expect(issued.status).toBe(201)
    await issued.body?.cancel()
    const list = await owner(path)
    expect(list.status).toBe(200)
    expect(list.headers.get("cache-control")).toBe("no-store")
    const rows = await readRows(list)
    expect(rows).toHaveLength(1)
    const [row] = rows
    if (!row) throw new Error("Expected one fixture row")
    expect(Object.hasOwn(row, "key")).toBe(false)
    expect(row.mask.endsWith("*".repeat(16))).toBe(true)
    const rename = { action: "rename", id: row.id, name: "Renamed" }
    const remove = { action: "delete", id: row.id }
    for (const body of [undefined, create, rename, remove])
      expect((await other(path, body)).status).toBe(403)
    expect(await readRows(await owner(second))).toHaveLength(0)
    expect((await owner(second, rename)).ok).toBe(false)
    expect((await owner(path, rename)).status).toBe(200)
    expect((await readRows(await owner(path)))[0]?.name).toBe("Renamed")
    expect((await owner(path, remove)).status).toBe(200)
    expect(await readRows(await owner(path))).toHaveLength(0)
  } finally {
    await server.close()
  }
})
