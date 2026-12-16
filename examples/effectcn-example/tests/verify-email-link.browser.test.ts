import { Array } from "effect"
import type { Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const verifyPage = "/auth/verify-email-link"
const accountPath = "/settings/account"
const signInPath = "/auth/sign-in"
const sendPath = "/api/auth/send-verification-email"
const completionPath = "/api/auth/verify-email"
const marker = "fixture-email-link-status"

async function safely<T>(step: string, run: () => Promise<T>) {
  try {
    return await run()
  } catch {
    throw new Error(`Private fixture failed: ${step}`)
  }
}

function privatePlaywright() {
  const env = process.env
  if (
    env["DEBUG"] ||
    env["DEBUG_FILE"] ||
    env["NODE_DEBUG"] ||
    env["NODE_DEBUG_NATIVE"] ||
    Array.some(["pwdebug", "pwdebugimpl"], (name) =>
      globalThis.Boolean(
        env[name.toUpperCase()] ||
          env[`npm_config_${name}`] ||
          env[`npm_package_config_${name}`]
      )
    )
  )
    throw new Error(
      "Private fixture requires request diagnostics to be disabled"
    )
  return safely("load Playwright", () => import("playwright"))
}

function object(value: unknown): value is object {
  return typeof value === "object" && value !== null
}

async function snapshot(page: Page, origin: string) {
  return safely("read session", async () => {
    const reply = await page.request.get(
      `${origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`,
      { maxRedirects: 0 }
    )
    const data: unknown = await reply.json()
    if (
      reply.status() !== 200 ||
      !object(data) ||
      !("session" in data) ||
      !("user" in data)
    )
      throw new Error("Expected a signed-in session")
    const { session, user } = data
    if (
      !object(session) ||
      !object(user) ||
      !("id" in session) ||
      typeof session.id !== "string" ||
      !("id" in user) ||
      typeof user.id !== "string" ||
      !("userId" in session) ||
      session.userId !== user.id ||
      !("emailVerified" in user) ||
      typeof user.emailVerified !== "boolean"
    )
      throw new Error("Expected a signed-in session")
    return { session: session.id, user: user.id, verified: user.emailVerified }
  })
}

const entryName = "Verify email by link"

const link = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true })

const sendButton = (page: Page) =>
  page.getByRole("button", { name: "Send Link", exact: true })

const text = (page: Page, value: string) =>
  page.getByText(value, { exact: true })

async function anonymousChecks(
  page: Page,
  {
    account,
    clean
  }: {
    readonly account: string
    readonly clean: string
  }
) {
  page.setDefaultTimeout(5000)
  const result = await safely("check anonymous access", async () => {
    const denied = await page.request.get(account, { maxRedirects: 0 })
    const view = await page.goto(clean)
    await text(
      page,
      "Could not check your email verification status."
    ).waitFor()
    if (!view) throw new Error("Expected status page response")
    return {
      denied:
        denied.status() === 303 && denied.headers()["location"] === signInPath,
      actions: await sendButton(page).count(),
      html: await view.text()
    }
  })
  expect(result.denied).toBe(true)
  expect(result.actions).toBe(0)
  for (const value of ["", `<meta name="${marker}" content="unknown">`]) {
    const inert = await safely(
      "check missing or malformed marker",
      async () => {
        const body = result.html.replace(
          `<meta name="${marker}" content="unavailable">`,
          value
        )
        if (body === result.html) throw new Error("Expected a status marker")
        await page.route(clean, (route) =>
          safely("serve modified page", () =>
            route.fulfill({ contentType: "text/html", body })
          )
        )
        await page.goto(clean)
        await page.waitForFunction(() =>
          globalThis.Boolean(document.documentElement.dataset["mode"])
        )
        await page.unroute(clean)
        return (
          page.url() === clean &&
          (await page.locator("#app").textContent()) === ""
        )
      }
    )
    expect(inert).toBe(true)
  }
}

it("requests a link explicitly and confirms it by normal same-session Chromium navigation", async () => {
  const { chromium } = await privatePlaywright()
  let delivery: string | undefined
  let count = 0
  const example = await safely("start fixture", () =>
    startExample({
      port: 0,
      database: "fixture",
      captureVerificationLink(value) {
        if (!count) delivery = value
        count = Math.min(count + 1, 2)
      }
    })
  )
  const { origin } = example
  const clean = `${origin}${verifyPage}`
  const account = `${origin}${accountPath}`
  try {
    const executable = process.env["CHROMIUM_PATH"]
    const browser = await safely("launch Chromium", () =>
      chromium.launch(executable ? { executablePath: executable } : {})
    )
    try {
      const page = await safely("open fresh page", () => browser.newPage())
      page.setDefaultTimeout(5000)
      let sends = 0
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === sendPath
        )
          sends++
      })
      await safely("sign in", async () => {
        await page.goto(`${origin}${signInPath}`)
        await page.getByLabel("Username", { exact: true }).fill(fixture.email)
        await page
          .getByLabel("Password", { exact: true })
          .fill(fixture.password)
        await page.getByRole("button", { name: "Sign In", exact: true }).click()
        await page.waitForURL(account)
      })
      const before = await snapshot(page, origin)
      expect(before.verified).toBe(false)
      const entry = link(page, entryName)
      const entries = await safely("read Account entries", async () => ({
        link: await entry.count(),
        otp: await link(page, "Verify email").count(),
        signOut: await link(page, "Sign Out").count(),
        view: (await page.request.get(clean, { maxRedirects: 0 })).status()
      }))
      expect(entries).toStrictEqual({ link: 1, otp: 1, signOut: 1, view: 200 })
      const policy = await safely("follow Account entry", async () => {
        if ((await entry.getAttribute("href")) !== verifyPage)
          throw new Error("Expected fixed entry")
        const [reply] = await Promise.all([
          page.waitForResponse(clean),
          entry.click()
        ])
        await sendButton(page).waitFor()
        const headers = await reply.allHeaders()
        return {
          ok: reply.status() === 200 && page.url() === clean,
          noStore: headers["cache-control"] === "no-store",
          noReferrer: headers["referrer-policy"] === "no-referrer",
          cookie: Object.hasOwn(headers, "set-cookie")
        }
      })
      expect(policy).toStrictEqual({
        ok: true,
        noStore: true,
        noReferrer: true,
        cookie: false
      })
      expect([count, sends]).toStrictEqual([0, 0])
      await safely("request a link", async () => {
        await sendButton(page).click()
        await text(
          page,
          "Link request accepted. Delivery and verification are not confirmed."
        ).waitFor()
      })
      expect(page.url()).toBe(clean)
      expect([count, sends]).toStrictEqual([1, 1])
      expect((await snapshot(page, origin)).verified).toBe(false)

      const completion = await safely(
        "navigate to private confirmation",
        async () => {
          const target = delivery
          delivery = undefined
          if (!target) throw new Error("Missing private delivery")
          const url = new URL(target)
          if (url.origin !== origin || url.pathname !== completionPath)
            throw new Error("Unexpected delivery destination")
          const [navigation, reply] = await Promise.all([
            page.waitForRequest(
              (request) => new URL(request.url()).pathname === completionPath
            ),
            page.goto(target)
          ])
          if (!reply) throw new Error("Expected confirmation response")
          const headers = await reply.allHeaders()
          const body: unknown = await reply.json()
          return {
            noOrigin: !Object.hasOwn(await navigation.allHeaders(), "origin"),
            topLevelGet:
              navigation.isNavigationRequest() && navigation.method() === "GET",
            accepted:
              reply.status() === 200 &&
              object(body) &&
              "status" in body &&
              body.status === true &&
              Object.keys(body).length === 1,
            noCookieOrRedirect:
              !Object.hasOwn(headers, "set-cookie") &&
              !Object.hasOwn(headers, "location")
          }
        }
      )
      expect(completion).toStrictEqual({
        noOrigin: true,
        topLevelGet: true,
        accepted: true,
        noCookieOrRedirect: true
      })
      const actions = await safely(
        "manually return to the clean view",
        async () => {
          await page.goto(clean)
          await text(page, "Email verified.").waitFor()
          return sendButton(page).count()
        }
      )
      expect(page.url()).toBe(clean)
      expect(actions).toBe(0)
      const after = await snapshot(page, origin)
      expect(after.verified).toBe(true)
      expect(Object.is(after.user, before.user)).toBe(true)
      expect(Object.is(after.session, before.session)).toBe(true)
      const reloaded = await safely("reload Account", async () => {
        await page.goto(account)
        return {
          authorized:
            (await page.reload())?.status() === 200 &&
            (await page.getByRole("heading", { name: "Account" }).isVisible()),
          link: await entry.count(),
          otp: await link(page, "Verify email").count(),
          signOut: await link(page, "Sign Out").count()
        }
      })
      expect(reloaded).toStrictEqual({
        authorized: true,
        link: 0,
        otp: 0,
        signOut: 1
      })
      const fresh = await safely("open independent page", () =>
        browser.newPage()
      )
      await anonymousChecks(fresh, { account, clean })
      expect([count, sends]).toStrictEqual([1, 1])
    } finally {
      await safely("close Chromium", () => browser.close())
    }
  } finally {
    delivery = undefined
    await safely("close fixture", () => example.close())
  }
}, 20_000)

it.each(["default", "proxied"] as const)(
  "keeps link verification out of the %s fixture",
  async (mode) => {
    const { request } = await privatePlaywright()
    let captured = false
    const base = { port: 0, database: "fixture" as const }
    const publicOrigin = "http://127.0.0.1:1"
    const example = await safely("start excluded fixture", () =>
      startExample(
        mode === "default"
          ? base
          : {
              ...base,
              publicOrigin,
              captureVerificationLink() {
                captured = true
              }
            }
      )
    )
    try {
      const result = await safely("inspect excluded routes", async () => {
        const client = await request.newContext({
          baseURL: example.origin,
          maxRedirects: 0
        })
        try {
          const login = await client.post("/api/auth/sign-in/email", {
            headers: {
              Origin: mode === "default" ? example.origin : publicOrigin
            },
            data: { email: fixture.email, password: fixture.password }
          })
          if (login.status() !== 200)
            throw new Error("Expected a fixture session")
          const account = await client.get(accountPath)
          const html = await account.text()
          return {
            account: account.status(),
            otp: html.includes('href="/auth/verify-email"'),
            signOut: html.includes('href="/auth/sign-out"'),
            link: html.includes(verifyPage),
            view: (await client.get(verifyPage)).status()
          }
        } finally {
          await client.dispose()
        }
      })
      expect(result).toStrictEqual({
        account: 200,
        otp: true,
        signOut: true,
        link: false,
        view: 404
      })
      expect(captured).toBe(false)
    } finally {
      await safely("close fixture", () => example.close())
    }
  }
)
