import { Array } from "effect"
import { get } from "node:http"
import { text } from "node:stream/consumers"
import type { Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const recoveryPage = "/auth/password-recovery-otp"
const signInPage = "/auth/sign-in"
const signInPath = "/api/auth/sign-in/email"
const requestPath = "/api/auth/email-otp/request-password-reset"
const resetPath = "/api/auth/email-otp/reset-password"
const accountPath = "/settings/account"
const sessionPath =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
const marker = "fixture-password-recovery-otp"
const exactMarker = `<meta name="${marker}" content="enabled">`
const secondaryEmail = "secondary-recovery@example.test"
const newPassword = " synthetic-chromium-recovery "

async function safely<T>(step: string, run: () => Promise<T>) {
  try {
    return await run()
  } catch {
    throw new Error(`Private recovery fixture failed: ${step}`)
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
  ) {
    throw new Error(
      "Private recovery requires request diagnostics to be disabled"
    )
  }
  return safely("load Chromium driver", () => import("playwright"))
}

function bareQueryPage({
  origin,
  path
}: {
  readonly origin: string
  readonly path: string
}) {
  const { hostname, port } = new URL(origin)
  // Set the HTTP request target directly so the empty query delimiter is sent.
  return safely(
    "loopback page with bare query",
    () =>
      new Promise<{ status: number | undefined; text: () => Promise<string> }>(
        (resolve, reject) => {
          get(
            {
              hostname,
              port,
              path: `${path}?`,
              headers: { Origin: origin },
              signal: AbortSignal.timeout(4000)
            },
            (reply) => {
              resolve({ status: reply.statusCode, text: () => text(reply) })
            }
          ).once("error", reject)
        }
      )
  )
}

function localAuth(origin: string) {
  async function call(
    path: string,
    args: {
      body?: object
      cookie?: string
      headers?: globalThis.Record<string, string>
      method?: string
    } = {}
  ) {
    const { body, cookie, headers, method } = args
    return safely("loopback HTTP", () =>
      fetch(`${origin}${path}`, {
        method: method ?? (body ? "POST" : "GET"),
        ...(body ? { body: JSON.stringify(body) } : {}),
        headers: {
          Origin: origin,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers
        },
        redirect: "manual",
        signal: AbortSignal.timeout(4000)
      })
    )
  }
  async function login({
    email,
    password
  }: {
    readonly email: string
    readonly password: string
  }) {
    const result = await call(signInPath, { body: { email, password } })
    expect(result.status).toBe(200)
    const cookie = Array.map(
      result.headers.getSetCookie(),
      (part) => part.split(";", 1)[0]
    ).join("; ")
    if (!cookie) throw new Error("Synthetic session cookie absent")
    return cookie
  }
  async function session(cookie: string) {
    const reply = await call(sessionPath, { cookie })
    expect(reply.status).toBe(200)
    return safely("read synthetic session identity", async () => {
      const value: unknown = await reply.json()
      if (value === null) {
        return null
      }

      if (
        typeof value !== "object" ||
        !("session" in value) ||
        !("user" in value)
      ) {
        throw new Error("Synthetic session absent")
      }
      const { session: record, user } = value
      if (
        typeof record !== "object" ||
        record === null ||
        !("id" in record) ||
        typeof record.id !== "string" ||
        typeof user !== "object" ||
        user === null ||
        !("id" in user) ||
        typeof user.id !== "string" ||
        !("emailVerified" in user) ||
        typeof user.emailVerified !== "boolean"
      ) {
        throw new Error("Synthetic session invalid")
      }
      return { id: record.id, user: user.id, verified: user.emailVerified }
    })
  }
  return { call, login, session }
}

const entry = (page: Page) =>
  page.getByRole("link", { name: /^forgot password/iu })

const action = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true })

it("serves recovery only to an admitted direct fixture client", async () => {
  for (const mode of ["default", "proxied", "direct"] as const) {
    const app = await safely("start fixture", () =>
      startExample({
        database: "fixture",
        port: 0,
        ...(mode === "default"
          ? {}
          : {
              capturePasswordRecoveryOtp() {
                throw new Error("Expected page checks only")
              }
            }),
        ...(mode === "proxied" ? { publicOrigin: "http://127.0.0.1:3100" } : {})
      })
    )
    try {
      const { call, login } = localAuth(app.origin)
      const enabled = mode === "direct"
      const page = await call(recoveryPage)
      expect(page.status).toBe(enabled ? 200 : 404)
      expect(
        await safely("check recovery marker", async () =>
          (await page.text()).includes(exactMarker)
        )
      ).toBe(enabled)
      const signIn = await call(signInPage)
      expect(signIn.status).toBe(200)
      expect(
        await safely("check Sign In marker", async () =>
          (await signIn.text()).includes(exactMarker)
        )
      ).toBe(enabled)
      const checkEnabledRecovery = async () => {
        expect(page.headers.get("Cache-Control")).toBe("no-store")
        expect(page.headers.get("Referrer-Policy")).toBe("no-referrer")
        expect(signIn.headers.get("Cache-Control")).toBe("no-store")
        for (const suffix of [
          "?next=/settings/account",
          "?",
          "/",
          "/?from=fixture"
        ]) {
          const decorated =
            suffix === "?"
              ? await bareQueryPage({ origin: app.origin, path: recoveryPage })
              : await call(`${recoveryPage}${suffix}`)
          expect(decorated.status).toBe(404)
          expect(
            await safely("check decorated recovery has no marker", async () =>
              (await decorated.text()).includes(marker)
            )
          ).toBe(false)
        }
        for (const headers of [
          { Authorization: "fixture-placeholder" },
          { "Sec-Fetch-Site": "cross-site" },
          { Origin: "null" }
        ]) {
          expect((await call(recoveryPage, { headers })).status).toBe(404)
        }
        expect((await call(recoveryPage, { method: "HEAD" })).status).toBe(404)
        expect(
          (await call(recoveryPage, { cookie: "unrelated=local" })).status
        ).toBe(200)
        for (const suffix of ["?", "?from=fixture"]) {
          const decorated =
            suffix === "?"
              ? await bareQueryPage({ origin: app.origin, path: signInPage })
              : await call(`${signInPage}${suffix}`)
          expect(decorated.status).toBe(200)
          expect(
            await safely("check query Sign In marker", async () =>
              (await decorated.text()).includes(marker)
            )
          ).toBe(false)
        }
        const active = await login({
          email: fixture.email,
          password: fixture.password
        })
        for (const cookie of [
          active,
          "better-auth-effect-example.session_token=invalid"
        ]) {
          expect((await call(recoveryPage, { cookie })).status).toBe(404)
          expect(
            await safely("check credentialed Sign In marker", async () =>
              (await (await call(signInPage, { cookie })).text()).includes(
                marker
              )
            )
          ).toBe(false)
        }
      }
      if (enabled) await checkEnabledRecovery()
    } finally {
      await safely("close fixture", app.close)
    }
  }
})

it("keeps the recovery form and Sign In entry inert without a unique marker and clean URL", async () => {
  const { chromium } = await privatePlaywright()
  const app = await safely("start browser admission fixture", () =>
    startExample({
      database: "fixture",
      port: 0,
      capturePasswordRecoveryOtp() {
        throw new Error("Expected no recovery request")
      }
    })
  )
  try {
    const { call } = localAuth(app.origin)
    const html = await safely("read static fixture shell", async () =>
      (await call(signInPage)).text()
    )
    const shell = html.replace(exactMarker, "")
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await safely("start Chromium", () =>
      chromium.launch(executablePath ? { executablePath } : {})
    )
    try {
      const page = await safely("open isolated page", () =>
        browser.newPage({ serviceWorkers: "block" })
      )
      page.setDefaultTimeout(4000)
      let recoveryCalls = 0
      page.on("request", (request) => {
        const { pathname } = new URL(request.url())
        if (pathname === requestPath || pathname === resetPath)
          recoveryCalls += 1
      })
      const waitForAppInitialization = () =>
        safely("wait for app initialization", async () => {
          await page.waitForFunction(() => {
            const { mode } = document.documentElement.dataset
            return mode === "light" || mode === "dark"
          })
        })
      let documentHtml = shell
      await safely("serve static marker variants", () =>
        page.route(
          (url) =>
            url.origin === app.origin &&
            (url.pathname === recoveryPage || url.pathname === signInPage),
          (route) =>
            safely("serve static shell", () =>
              route.fulfill({ contentType: "text/html", body: documentHtml })
            )
        )
      )
      for (const [path, metadata] of [
        [recoveryPage, ""],
        [recoveryPage, exactMarker.replace("enabled", "unexpected")],
        [recoveryPage, exactMarker.repeat(2)],
        [`${recoveryPage}?`, exactMarker],
        [`${recoveryPage}#`, exactMarker]
      ] as const) {
        documentHtml = shell.replace("</head>", `${metadata}</head>`)
        await safely("open excluded document", () =>
          page.goto(`${app.origin}${path}`)
        )
        await waitForAppInitialization()
        const empty = await safely("verify app stayed inert", () =>
          page
            .locator("#app")
            .evaluate((element) => element.childElementCount === 0)
        )
        expect(empty).toBe(true)
      }
      for (const [path, metadata] of [
        [`${signInPage}#ignored`, exactMarker],
        [signInPage, ""]
      ] as const) {
        documentHtml = shell.replace("</head>", `${metadata}</head>`)
        await safely("open Sign In without recovery admission", () =>
          page.goto(`${app.origin}${path}`)
        )
        await waitForAppInitialization()
        const link = entry(page)
        expect(
          Object.is(
            await safely("read inert link destination", () =>
              link.getAttribute("href")
            ),
            null
          )
        ).toBe(true)
        expect(
          Object.is(
            await safely("read inert link accessibility", () =>
              link.getAttribute("aria-disabled")
            ),
            "true"
          )
        ).toBe(true)
      }
      expect(recoveryCalls).toBe(0)
    } finally {
      await safely("close Chromium", () => browser.close())
    }
  } finally {
    await safely("close admission fixture", app.close)
  }
})

it("recovers through the real form while preserving control values and not issuing a session", async () => {
  const { chromium } = await privatePlaywright()
  let code: string | undefined
  let deliveries = 0
  const app = await safely("start direct fixture", () =>
    startExample({
      database: "fixture",
      port: 0,
      capturePasswordRecoveryOtp(otp) {
        code = otp
        deliveries += 1
      }
    })
  )
  const release = Promise.withResolvers<boolean>()
  try {
    const { call, login, session } = localAuth(app.origin)
    expect(
      (
        await call("/api/auth/sign-up/email", {
          body: {
            name: "Unrelated recovery account",
            username: "recovery.second",
            email: secondaryEmail,
            password: fixture.password
          }
        })
      ).status
    ).toBe(200)
    const a = await login({ email: fixture.email, password: fixture.password })
    const b = await login({ email: fixture.email, password: fixture.password })
    const other = await login({
      email: secondaryEmail,
      password: fixture.password
    })
    const first = await session(a),
      second = await session(b),
      unrelated = await session(other)
    if (!first || !second || !unrelated)
      throw new Error("Prior synthetic sessions missing")
    expect(
      first.id !== second.id &&
        first.user === second.user &&
        first.user !== unrelated.user &&
        !first.verified
    ).toBe(true)
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await safely("start Chromium", () =>
      chromium.launch(executablePath ? { executablePath } : {})
    )
    try {
      const caller = await safely("create isolated Chromium context", () =>
        browser.newContext({ serviceWorkers: "block" })
      )
      const page = await safely("open isolated page", () => caller.newPage())
      page.setDefaultTimeout(4000)
      let requests = 0
      let resets = 0
      page.on("request", (r) => {
        const path = new URL(r.url()).pathname
        if (r.method() === "POST" && path === requestPath) requests += 1
        if (r.method() === "POST" && path === resetPath) resets += 1
      })
      let holdReset = false
      await safely("hold second reset request", () =>
        page.route(`${app.origin}${resetPath}`, async (route) => {
          if (holdReset) await release.promise
          await safely("forward private reset", () => route.continue())
        })
      )
      await safely("open Sign In", () =>
        page.goto(`${app.origin}${signInPage}`)
      )
      expect(
        await safely("read recovery entry", () =>
          entry(page).getAttribute("href")
        )
      ).toBe(recoveryPage)
      await safely("open recovery", () => entry(page).click())
      await safely("wait for the ready form", () =>
        action(page, "Send Code").waitFor()
      )
      expect(requests).toBe(0)
      const email = page.getByLabel("Email", { exact: true })
      const emailNode = await safely("capture stable email node", () =>
        email.elementHandle()
      )
      await safely("enter synthetic email", () => email.fill(fixture.email))
      await safely("request code", () => action(page, "Send Code").click())
      const otpField = page.getByLabel("Recovery code", { exact: true })
      await safely("wait for confirmation form", () => otpField.waitFor())
      const exactNode = await safely("compare retained email node", () =>
        email.evaluate((element, before) => element === before, emailNode)
      )
      expect(exactNode).toBe(true)
      expect(
        Object.is(
          await safely("read retained email", () => email.inputValue()),
          fixture.email
        )
      ).toBe(true)
      await safely("release email node handle", () => emailNode.dispose())
      expect(requests).toBe(1)
      expect(deliveries).toBe(1)
      expect(resets).toBe(0)
      const captured = code
      code = undefined
      if (!captured) throw new Error("Private recovery code absent")
      await safely("prove leading zero kept in the form", () =>
        otpField.fill("012345")
      )
      expect(
        Object.is(
          await safely("read synthetic leading-zero input", () =>
            otpField.inputValue()
          ),
          "012345"
        )
      ).toBe(true)
      expect(resets).toBe(0)
      const wrongCode = captured === "000000" ? "000001" : "000000"
      await safely("enter a different synthetic code", () =>
        otpField.fill(wrongCode)
      )
      const password = page.getByLabel("New password", { exact: true })
      await safely("enter synthetic new password", () =>
        password.fill(newPassword)
      )
      await safely("toggle password visibility", () =>
        action(page, "Show password").click()
      )
      expect(
        await safely("check exposed input type", () =>
          password.getAttribute("type")
        )
      ).toBe("text")
      expect(
        Object.is(
          await safely("check unchanged password value", () =>
            password.inputValue()
          ),
          newPassword
        )
      ).toBe(true)
      await safely("submit rejected reset", () =>
        action(page, "Reset Password").click()
      )
      await safely("wait for generic reset error", () =>
        page
          .getByRole("alert")
          .filter({ hasText: /^Could not confirm password reset\.$/u })
          .waitFor()
      )
      expect(new URL(page.url()).pathname).toBe(recoveryPage)
      expect(
        Object.is(
          await safely("verify retained code after rejection", () =>
            otpField.inputValue()
          ),
          wrongCode
        )
      ).toBe(true)
      expect(
        Object.is(
          await safely("verify retained password after rejection", () =>
            password.inputValue()
          ),
          newPassword
        )
      ).toBe(true)
      expect(resets).toBe(1)
      await safely("enter private synthetic code", () =>
        otpField.fill(captured)
      )
      await safely("show password before resubmission", () =>
        action(page, "Show password").click()
      )
      holdReset = true
      const entered = safely("observe reset POST without payload", () =>
        page.waitForRequest(
          (r) =>
            r.method() === "POST" && new URL(r.url()).pathname === resetPath
        )
      )
      await Promise.all([
        entered,
        safely("submit reset form", () =>
          action(page, "Reset Password").click()
        )
      ])
      expect(
        await safely("check remasked input type", () =>
          password.getAttribute("type")
        )
      ).toBe("password")
      expect(
        Object.is(
          await safely("check unmodified submitted password", () =>
            password.inputValue()
          ),
          newPassword
        )
      ).toBe(true)
      expect(
        await safely("check pending submit", () =>
          action(page, "Reset Password").isDisabled()
        )
      ).toBe(true)
      expect(
        await safely("check pending code", () => otpField.isDisabled())
      ).toBe(true)
      expect(new URL(page.url()).pathname).toBe(recoveryPage)
      expect(resets).toBe(2)
      release.resolve(true)
      await safely("wait for the fixed Sign In return", () =>
        page.waitForURL(`${app.origin}${signInPage}`)
      )
      const anonymous = await safely(
        "verify caller remains anonymous",
        async () => {
          const reply = await page.request.get(`${app.origin}${sessionPath}`)
          return reply.status() === 200 && (await reply.json()) === null
        }
      )
      expect(anonymous).toBe(true)
      expect(resets).toBe(2)
    } finally {
      release.resolve(true)
      await safely("close Chromium", () => browser.close())
    }
    for (const cookie of [a, b]) {
      expect(Object.is(await session(cookie), null)).toBe(true)
      expect((await call(accountPath, { cookie })).status).toBe(303)
    }
    const surviving = await session(other)
    expect(
      surviving?.id === unrelated.id && surviving.user === unrelated.user
    ).toBe(true)
    expect((await call(accountPath, { cookie: other })).status).toBe(200)
    expect(
      (
        await call(signInPath, {
          body: { email: fixture.email, password: fixture.password }
        })
      ).status
    ).toBe(401)
    const fresh = await session(
      await login({ email: fixture.email, password: newPassword })
    )
    expect(
      fresh?.user === first.user &&
        fresh.id !== first.id &&
        fresh.id !== second.id &&
        fresh.verified
    ).toBe(true)
  } finally {
    release.resolve(true)
    await safely("close disposable fixture", app.close)
  }
}, 15_000)
