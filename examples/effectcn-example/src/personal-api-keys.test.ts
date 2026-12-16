import { createAdaptorServer } from "@hono/node-server"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { randomBytes } from "node:crypto"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"
import {
  handleFixturePersonalApiKeys,
  personalApiKeyDisabledPaths,
  personalApiKeyPlugin,
  personalApiKeysPath
} from "../server/security-personal-keys"

const signUp = "/api/auth/sign-up/email"
const denied = { confirmed: false }

async function bundle() {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("../tests/personal-api-keys-client.test.ts", import.meta.url)
        ),
        formats: ["es"]
      }
    }
  })
  const built =
    Array.isArray(result) && result.length === 1 ? result[0] : undefined
  if (!built || !("output" in built) || built.output.length !== 1) {
    throw new Error("Browser fixture did not build as one script")
  }
  return built.output[0].code
}

const unavailable = (_request: Request, _target: string | undefined) =>
  Promise.resolve(new Response(null, { status: 503 }))

async function startFixture(script = "") {
  const database = new DatabaseSync(":memory:")
  let dispatch = unavailable
  const server = createAdaptorServer({
    overrideGlobalObjects: false,
    fetch: (request, { incoming }) => dispatch(request, incoming.url)
  })
  const close = async () => {
    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error)
          else resolve()
        })
      })
    } finally {
      database.close()
    }
  }
  try {
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address()
    if (!address || typeof address === "string")
      throw new Error("Missing loopback listener")
    const origin = `http://127.0.0.1:${address.port}`
    const options = {
      baseURL: origin,
      secret: randomBytes(32).toString("hex"),
      database,
      emailAndPassword: { enabled: true },
      plugins: [personalApiKeyPlugin()],
      disabledPaths: [...personalApiKeyDisabledPaths],
      logger: { disabled: true }
    }
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    const auth = betterAuth(options)
    const readSession = (headers: Headers) =>
      auth.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true }
      })
    dispatch = async (request, target) => {
      const path = new URL(request.url).pathname
      if (path === personalApiKeysPath) {
        return handleFixturePersonalApiKeys(request, {
          requestOrigin: origin,
          authOrigin: origin,
          target,
          auth: auth.api,
          readSession
        })
      }
      if (path.startsWith("/api/auth/")) return auth.handler(request)
      if (path === "/fixture.js") {
        return new Response(script, {
          headers: { "Content-Type": "text/javascript" }
        })
      }
      if (path === "/" && (await readSession(request.headers))) {
        return new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><main></main><script type="module" src="/fixture.js"></script></html>',
          {
            headers: { "Content-Type": "text/html" }
          }
        )
      }
      return new Response(null, { status: 404 })
    }
    return { origin, close, verify: auth.api.verifyApiKey }
  } catch (cause) {
    await close()
    throw cause
  }
}

function fixtureRequest(
  origin: string,
  path: string,
  options: {
    cookie?: string
    body?: object
    source?: string
  } = {}
) {
  const { cookie, body, source = origin } = options
  return fetch(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: source,
      ...(cookie && { Cookie: cookie }),
      ...(body && { "Content-Type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error"
  })
}

async function register(origin: string, label: string) {
  const response = await fixtureRequest(origin, signUp, {
    body: {
      name: label,
      email: `${label}@example.test`,
      password: randomBytes(24).toString("hex")
    }
  })
  expect(response.status).toBe(200)
  await response.body?.cancel()
  const cookie = response.headers.getSetCookie()[0]?.split(";", 1)[0]
  if (!cookie) throw new Error("No fixture session cookie")
  return cookie
}

function privateResponse(response: Response, status: number) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.has("Set-Cookie")).toBe(false)
}

async function credentialsFromIssue(response: Response) {
  privateResponse(response, 201)
  const result: unknown = await response.json()
  if (
    !result ||
    typeof result !== "object" ||
    !("key" in result) ||
    typeof result.key !== "string" ||
    result.key.length < 16
  ) {
    throw new Error("Missing issuance result")
  }
  expect(Object.keys(result)).toStrictEqual(["key"])
  return result.key
}

async function read(origin: string, cookie: string, params = "") {
  const response = await fixtureRequest(
    origin,
    `${personalApiKeysPath}${params}`,
    {
      cookie
    }
  )
  privateResponse(response, 200)
  const raw = await response.text()
  // Only booleans enter diagnostics; even a faulty projection cannot print a key or hash.
  const result = JSON.parse(raw) as {
    rows: {
      id: string
      name: string | null
      mask: string
      createdAt: string
      expiresAt: string | null
      requestCount: number
      lastRequest: string | null
    }[]
    hasNext: boolean
  }
  expect(
    result.rows.every(
      (row) =>
        Object.keys(row).sort().join(",") ===
        "createdAt,enabled,expiresAt,id,lastRequest,mask,name,remaining,requestCount"
    )
  ).toBe(true)
  expect(result.rows.every((row) => /^.{0,6}\*{16}$/u.test(row.mask))).toBe(
    true
  )
  return { raw, rows: result.rows, hasNext: result.hasNext }
}

test("only a live, same-origin session may issue, list, rename or delete its own personal keys", async () => {
  const fixture = await startFixture()
  const { origin } = fixture
  const issue = { action: "create", expiration: "never" }
  try {
    for (const body of [
      undefined,
      issue,
      { action: "rename", id: "unknown", name: "New" },
      { action: "delete", id: "unknown" }
    ]) {
      const response = await fixtureRequest(
        origin,
        personalApiKeysPath,
        body === undefined ? {} : { body }
      )
      privateResponse(response, 401)
      expect(
        Object.is(JSON.stringify(await response.json()), JSON.stringify(denied))
      ).toBe(true)
    }
    const cookie = await register(origin, "owner")
    const other = await register(origin, "other")
    const owner = (body: object) =>
      fixtureRequest(origin, personalApiKeysPath, { cookie, body })
    const reject = async (response: Response, status: number) => {
      privateResponse(response, status)
      expect(
        Object.is(JSON.stringify(await response.json()), JSON.stringify(denied))
      ).toBe(true)
    }
    await reject(
      await fixtureRequest(origin, personalApiKeysPath, {
        cookie,
        body: issue,
        source: "http://untrusted.example.test"
      }),
      403
    )
    await reject(await owner({ ...issue, organizationId: "other" }), 400)
    await reject(await owner({ ...issue, expiration: "1" }), 400)
    expect((await read(origin, cookie)).rows).toHaveLength(0)

    const oneTime = await credentialsFromIssue(await owner(issue))
    const day30 = await credentialsFromIssue(
      await owner({ ...issue, name: "  Zulu  ", expiration: "30" })
    )
    const day90 = await credentialsFromIssue(
      await owner({ ...issue, name: "Alpha", expiration: "90" })
    )
    const listed = await read(origin, cookie, "?sort=name%3Aasc&page=0")
    expect(
      [oneTime, day30, day90].some((secret) => listed.raw.includes(secret))
    ).toBe(false)
    expect(JSON.stringify(listed.rows.map((row) => row.name))).toBe(
      '[null,"Alpha","Zulu"]'
    )
    expect(listed.rows[0]?.expiresAt).toBeNull()
    const days = (name: string) => {
      const row = listed.rows.find((candidate) => candidate.name === name)
      if (!row?.expiresAt) return 0
      return Math.round(
        (Date.parse(row.expiresAt) - Date.parse(row.createdAt)) / 86_400_000
      )
    }
    expect(days("Zulu")).toBe(30)
    expect(days("Alpha")).toBe(90)
    const id = listed.rows[0]?.id
    if (!id) throw new Error("Missing personal key row")
    expect((await read(origin, other)).rows).toHaveLength(0)
    for (const body of [
      { action: "rename", id, name: "Not owned" },
      { action: "delete", id }
    ]) {
      await reject(
        await fixtureRequest(origin, personalApiKeysPath, {
          cookie: other,
          body
        }),
        404
      )
    }
    await reject(await owner({ action: "rename", id, name: " " }), 400)
    expect(
      Object.is(
        (await read(origin, cookie, "?sort=name%3Aasc&page=0")).raw,
        listed.raw
      )
    ).toBe(true)
    expect(
      (
        await fixtureRequest(origin, "/api/auth/api-key/create", {
          cookie,
          body: {}
        })
      ).status
    ).toBe(404)
    expect((await fixture.verify({ body: { key: oneTime } })).valid).toBe(true)
    const used = (await read(origin, cookie)).rows.find((row) => row.id === id)
    expect(used?.requestCount).toBe(1)
    expect(used?.lastRequest).not.toBeNull()
    const rename = await owner({ action: "rename", id, name: "Renamed" })
    privateResponse(rename, 200)
    expect(
      Object.is(JSON.stringify(await rename.json()), '{"confirmed":true}')
    ).toBe(true)
    expect(
      (await read(origin, cookie)).rows.some(
        (row) => row.id === id && row.name === "Renamed"
      )
    ).toBe(true)
    const removed = await owner({ action: "delete", id })
    privateResponse(removed, 200)
    expect(
      Object.is(JSON.stringify(await removed.json()), '{"confirmed":true}')
    ).toBe(true)
    expect((await read(origin, cookie)).rows.some((row) => row.id === id)).toBe(
      false
    )
    expect((await fixture.verify({ body: { key: oneTime } })).valid).toBe(false)
  } finally {
    await fixture.close()
  }
}, 20_000)

test("protected card supports explicit reveal and copy, masked rows, paging, sorting and confirmed actions", async () => {
  const fixture = await startFixture(await bundle())
  try {
    const cookie = await register(fixture.origin, "browser")
    const browser = await chromium.launch(
      existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {}
    )
    try {
      const context = await browser.newContext({
        permissions: ["clipboard-read", "clipboard-write"]
      })
      // Supply the session via the browser cookie jar, not via URL or DOM.
      const separator = cookie.indexOf("=")
      await context.addCookies([
        {
          name: cookie.slice(0, separator),
          value: cookie.slice(separator + 1),
          url: fixture.origin
        }
      ])
      const page = await context.newPage()
      page.setDefaultTimeout(3000)
      await page.goto(fixture.origin)
      await page.getByText("No API keys yet").waitFor()
      await page
        .getByRole("button", { name: "Create API key", exact: true })
        .click()
      const create = page.getByRole("dialog", { name: "Create API key" })
      await create.getByLabel("Name").fill("Zulu")
      await create.getByLabel("Expiration").selectOption("90")
      await create.getByRole("button", { name: "Create API key" }).click()
      const reveal = page.getByRole("dialog", { name: "New API key" })
      await reveal.waitFor()
      const issued = reveal.getByLabel("Issued API key")
      expect(await issued.count()).toBe(0)
      await page.evaluate(() => navigator.clipboard.writeText("unchanged"))
      await reveal.getByRole("button", { name: "Reveal key" }).click()
      expect(
        await issued.evaluate(
          (element) =>
            element instanceof HTMLInputElement && element.value.length >= 16
        )
      ).toBe(true)
      expect(
        await page.evaluate(
          async () => (await navigator.clipboard.readText()) === "unchanged"
        )
      ).toBe(true)
      await reveal.getByRole("button", { name: "Copy API key" }).click()
      await reveal.getByText("Copied to clipboard").waitFor()
      expect(
        await page.evaluate(async () => {
          const field = document.querySelector<HTMLInputElement>(
            "input[aria-label='Issued API key']"
          )
          return (
            !!field?.value &&
            field.value === (await navigator.clipboard.readText())
          )
        })
      ).toBe(true)
      await page.evaluate(() => navigator.clipboard.writeText(""))
      await page.keyboard.press("Escape")
      await reveal.waitFor({ state: "detached" })
      expect(
        await page.locator("input[aria-label='Issued API key']").count()
      ).toBe(0)
      const row = page.getByRole("listitem").filter({ hasText: "Zulu" })
      await row.getByText("Enabled · Requests: 0").waitFor()
      await row.getByText("Last request: Never").waitFor()
      expect(
        await row
          .locator("code")
          .evaluate((node) => /^.{0,6}\*{16}$/u.test(node.textContent))
      ).toBe(true)
      for (let i = 0; i < 10; i++) {
        const response = await fixtureRequest(
          fixture.origin,
          personalApiKeysPath,
          {
            cookie,
            body: { action: "create", expiration: "never", name: `Alpha ${i}` }
          }
        )
        privateResponse(response, 201)
        await response.body?.cancel()
      }
      await page.reload()
      const sort = page.getByLabel("Sort by")
      await sort.selectOption("name:asc")
      await page.getByRole("listitem").first().getByText("Alpha 0").waitFor()
      await page.getByRole("button", { name: "Next page" }).click()
      await row.waitFor()
      await page.getByRole("button", { name: "Previous page" }).click()
      await page.getByRole("listitem").first().getByText("Alpha 0").waitFor()
      await sort.selectOption("name:desc")
      await page.getByRole("listitem").first().getByText("Zulu").waitFor()
      await sort.selectOption("createdAt:asc")
      await page.getByRole("listitem").first().getByText("Zulu").waitFor()
      await sort.selectOption("createdAt:desc")
      await page
        .getByRole("listitem")
        .first()
        .getByText(/^Alpha /u)
        .waitFor()
      await sort.selectOption("createdAt:asc")
      await row.getByRole("button", { name: "Edit API key" }).click()
      const edit = page.getByRole("dialog", { name: "Edit API key" })
      await edit.getByLabel("Name").fill("Renamed")
      await edit.getByRole("button", { name: "Save changes" }).click()
      const renamed = page.getByRole("listitem").filter({ hasText: "Renamed" })
      await renamed.waitFor()
      await sort.selectOption("name:asc")
      await page.getByRole("button", { name: "Next page" }).click()
      await renamed.getByRole("button", { name: "Delete API key" }).click()
      const remove = page.getByRole("alertdialog", { name: "Delete API key" })
      await remove.getByRole("button", { name: "Cancel" }).click()
      await renamed.getByRole("button", { name: "Delete API key" }).click()
      await remove.getByRole("button", { name: "Delete API key" }).click()
      await renamed.waitFor({ state: "detached" })
      await page.getByRole("listitem").first().getByText("Alpha 0").waitFor()
      expect(
        (await read(fixture.origin, cookie)).rows.some(
          (key) => key.name === "Renamed"
        )
      ).toBe(false)
    } finally {
      await browser.close()
    }
  } finally {
    await fixture.close()
  }
}, 40_000)
