import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { createServer } from "vite"
import { expect, test } from "vitest"

const fixtureSignIn = "/auth/sign-in"
const challenge = "/auth/two-factor"
const account = "/settings/account"
const security = "/settings/security"
const publicContract = "/installed-sign-in"
const pages = new Set([
  fixtureSignIn,
  challenge,
  account,
  security,
  publicContract
])

async function loopback(emailEnabled: boolean) {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-challenge-"))
  const server = await createServer({
    configFile: false,
    envDir: false,
    cacheDir,
    server: { host: "127.0.0.1", port: 0, watch: null },
    plugins: [
      {
        name: "local-challenge-fixture",
        configureServer(vite) {
          vite.middlewares.use((request, response, next) => {
            const requestUrl = request.url ?? "/"
            const { pathname: path } = new URL(requestUrl, "http://127.0.0.1")
            if (!pages.has(path)) {
              next()
              return
            }
            response.setHeader("Content-Type", "text/html; charset=utf-8")
            response.setHeader("Cache-Control", "no-store")
            const html = `<!doctype html><main id="app"></main><script type="module">
              import { BrowserHost } from "effect/ui/html";
              import { Effect, Layer } from "effect";
              import { createAuthClient } from "better-auth/client";
              import { usernameClient } from "better-auth/client/plugins";
              import { signInEmailLayer, signInUsernameLayer } from "@better-auth-ui/effect-ui";
              import { ChallengeSignInWithUsername } from "/src/components/auth/sign-in-with-username.ts";
              const continuationUrl = "/src/two-factor-continuation.ts";
              const root = document.querySelector("#app");
              const client = createAuthClient({ plugins: [usernameClient()] });
              if (location.pathname === "${publicContract}") {
                const { mountPublicContract } = await import("/tests/sign-in-public-contract.ts");
                mountPublicContract(root, new URL(location.href).searchParams.get("component"));
              } else if (location.pathname === "${fixtureSignIn}") {
                BrowserHost.mount(ChallengeSignInWithUsername, {}, root, {
                  async onEmit(event) {
                    if (event._tag === "ChallengeRequired") {
                      const continuation = await import(/* @vite-ignore */ continuationUrl);
                      continuation.beginTwoFactorContinuation(event.methods, new URL(location.href), true);
                      location.assign("${challenge}");
                    } else if (event._tag === "SignedIn") {
                      location.assign("${account}");
                    }
                  }
                }).pipe(Layer.provide(Layer.merge(signInEmailLayer(client), signInUsernameLayer(client))),
                  Layer.launch, Effect.runFork);
              } else if (location.pathname === "${challenge}") {
                const continuation = await import(/* @vite-ignore */ continuationUrl);
                continuation.mountTwoFactorContinuation(root, {
                  emailEnabled: ${emailEnabled},
                  plugin: { viewPaths: { auth: { twoFactor: "two-factor" } }, codeLength: 8, backupCodes: ${!emailEnabled}, trustDevice: ${!emailEnabled} }
                });
              }
            </script>`
            void vite
              .transformIndexHtml(requestUrl, html)
              .then((content) => {
                response.end(content)
              })
              .catch(() => {
                response.statusCode = 500
                response.end("Could not transform fixture")
              })
          })
        }
      }
    ]
  })
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string") {
      throw new Error("No loopback address")
    }
    return {
      origin: `http://127.0.0.1:${address.port}`,
      async close() {
        await server.close()
        await rm(cacheDir, { recursive: true, force: true })
      }
    }
  } catch (cause) {
    await server.close()
    await rm(cacheDir, { recursive: true, force: true })
    throw cause
  }
}

test.each([
  {
    kind: "email",
    identifier: "fixture@example.test",
    method: "totp",
    emailEnabled: false
  },
  {
    kind: "username",
    identifier: "fixture",
    method: "backup-code",
    emailEnabled: false
  },
  {
    kind: "email",
    identifier: "fixture@example.test",
    method: "otp",
    emailEnabled: true
  },
  {
    kind: "username",
    identifier: "fixture",
    method: "totp",
    emailEnabled: false,
    badSession: "absent"
  },
  {
    kind: "email",
    identifier: "fixture@example.test",
    method: "totp",
    emailEnabled: false,
    badSession: "different"
  },
  {
    kind: "email",
    identifier: "fixture@example.test",
    method: "totp",
    emailEnabled: false,
    returnTo: "/auth/redirect?next=%2Fsettings%2Fsecurity",
    landing: security
  },
  {
    kind: "username",
    identifier: "fixture",
    method: "totp",
    emailEnabled: false,
    returnTo:
      "https://external.example.test/auth/redirect?next=%2Fsettings%2Fsecurity"
  },
  {
    kind: "email",
    identifier: "fixture@example.test",
    method: "totp",
    emailEnabled: false,
    returnTo: "/auth/redirect?next=%2Fsettings%2Fsecurity",
    landing: security,
    cancel: true
  }
])(
  "$kind sign-in: $method with session issue $badSession, target $returnTo, cancel $cancel",
  async ({
    kind,
    identifier,
    method,
    emailEnabled,
    badSession,
    returnTo,
    landing,
    cancel
  }) => {
    const app = await loopback(emailEnabled)
    try {
      const executablePath =
        process.env["CHROMIUM_PATH"] ??
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(5000)
        const requests: string[] = []
        const trustFlags: (boolean | undefined)[] = []
        const user = { id: "fixture-user" }
        const code = method === "backup-code" ? "fixture-only" : "12345678"
        let acceptedCode = false
        let verified = false
        await page.route("https://external.example.test/**", (route) =>
          route.abort()
        )
        await page.route("**/api/auth/**", async (route) => {
          const request = route.request()
          const url = new URL(request.url())
          requests.push(url.pathname + url.search)
          const respond = (
            json: unknown,
            status = 200,
            headers?: Record<string, string>
          ) => route.fulfill({ status, json, ...(headers ? { headers } : {}) })
          if (url.pathname === `/api/auth/sign-in/${kind}`) {
            await respond(
              {
                twoFactorRedirect: true,
                twoFactorMethods: ["otp", "totp", "fixture-unsupported"]
              },
              200,
              {
                "Set-Cookie":
                  "fixture-challenge=pending; HttpOnly; SameSite=Lax; Path=/"
              }
            )
          } else if (url.pathname === "/api/auth/get-session") {
            const otherUser = { id: "different-fixture-user" }
            const sessionUser = badSession === "different" ? otherUser : user
            await respond(
              verified && badSession !== "absent"
                ? { user: sessionUser, session: { userId: sessionUser.id } }
                : null
            )
          } else if (
            url.pathname === "/api/auth/two-factor/send-otp" &&
            emailEnabled
          ) {
            await respond({ status: true })
          } else if (url.pathname === `/api/auth/two-factor/verify-${method}`) {
            const cookie = await request.headerValue("cookie")
            const body = request.postDataJSON() as {
              code?: unknown
              trustDevice?: boolean
            }
            trustFlags.push(body.trustDevice)
            if (
              request.method() === "POST" &&
              cookie?.includes("fixture-challenge=pending") &&
              body.code === code &&
              acceptedCode &&
              !verified
            ) {
              verified = true
              await respond({ user, token: "disposable-fixture-token" }, 200, {
                "Set-Cookie":
                  "fixture-challenge=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/"
              })
            } else {
              await respond(
                { code: "INVALID_CODE", message: "fixture-internal-error" },
                401
              )
            }
          } else {
            await respond(null, 404)
          }
        })
        const signIn = new URL(fixtureSignIn, app.origin)
        if (returnTo) signIn.searchParams.set("returnTo", returnTo)
        await page.goto(signIn.href)
        await page.locator('input[name="identifier"]').fill(identifier)
        await page.locator('input[name="password"]').fill("disposable-fixture")
        await page.getByRole("button", { name: "Sign In", exact: true }).click()
        await expect
          .poll(() => page.url(), { timeout: 2500 })
          .toBe(app.origin + challenge)
        const heading = page.getByRole("heading", {
          name: "Two-Factor Authentication"
        })
        await heading.waitFor()
        expect(requests).toStrictEqual([`/api/auth/sign-in/${kind}`])
        const stored = await page.evaluate(() => ({
          values: Object.values(sessionStorage).map((value) =>
            globalThis.String(value)
          ),
          local: Object.entries(localStorage),
          cookieVisible: document.cookie.includes("fixture-challenge")
        }))
        const expected = [
          JSON.stringify(["totp", "otp"]),
          ...(landing === security ? ["security"] : [])
        ]
        expect(new Set(stored.values)).toStrictEqual(new Set(expected))
        expect(stored.values).toHaveLength(expected.length)
        expect(stored.local).toStrictEqual([])
        expect(stored.cookieVisible).toBe(false)
        await page.reload()
        await heading.waitFor()
        const cancelChallenge = async () => {
          await page.getByRole("link", { name: "Back to sign in" }).click()
          await page.waitForURL(app.origin + fixtureSignIn)
          expect(
            await page.evaluate(() => Object.entries(sessionStorage))
          ).toStrictEqual([])
          expect(requests).toStrictEqual([`/api/auth/sign-in/${kind}`])
          expect(trustFlags).toStrictEqual([])
        }
        if (cancel) {
          await cancelChallenge()
          return
        }
        const entry = page.locator('input[autocomplete="one-time-code"]')
        const trust = page.getByRole("checkbox", { name: "Trust this device" })
        expect(await trust.count()).toBe(emailEnabled ? 0 : 1)
        expect(
          await page
            .getByRole("checkbox", { name: "Trust this device", checked: true })
            .count()
        ).toBe(0)
        if (!emailEnabled) await trust.check()
        expect(
          await page.getByRole("button", { name: "Use a backup code" }).count()
        ).toBe(emailEnabled ? 0 : 1)
        if (method === "backup-code") {
          await page.getByRole("button", { name: "Use a backup code" }).click()
        }
        const emailLabel = "Use an emailed code"
        const emailedCode = page.getByRole("button", { name: emailLabel })
        expect(await emailedCode.count()).toBe(emailEnabled ? 1 : 0)
        if (emailEnabled) await emailedCode.click()
        expect(await entry.isDisabled()).toBe(emailEnabled)
        if (emailEnabled)
          await page.getByRole("button", { name: "Email me a code" }).click()
        const verify = page.getByRole("button", { name: "Verify", exact: true })
        const checkIncompleteCode = async () => {
          expect(await verify.isDisabled()).toBe(true)
          await entry.fill("123456")
          expect(await verify.isDisabled()).toBe(true)
          expect(requests.some((path) => path.includes("/verify-"))).toBe(false)
        }
        if (method !== "backup-code") await checkIncompleteCode()
        await entry.fill(code)
        if (method === "backup-code") await verify.click()
        const alert = page.getByRole("alert")
        await expect
          .poll(() => alert.textContent())
          .toBe("Unable to verify the code. Try again.")
        expect(await entry.inputValue()).toBe("")
        expect(page.url()).toBe(app.origin + challenge)
        const freshSessionPath = "/api/auth/get-session?disableCookieCache=true"
        expect(requests).not.toContain(freshSessionPath)

        acceptedCode = true
        await entry.fill(code)
        if (method === "backup-code") await verify.click()
        const checkUnconfirmedSession = async () => {
          await expect
            .poll(() => alert.textContent())
            .toBe("Could not confirm your session. Return to sign in.")
          expect(page.url()).toBe(app.origin + challenge)
        }
        if (badSession) await checkUnconfirmedSession()
        else await page.waitForURL(app.origin + (landing ?? account))
        expect(trustFlags).toStrictEqual(
          emailEnabled ? [undefined, undefined] : [true, true]
        )
        const verifyPath = `/api/auth/two-factor/verify-${method}`
        expect(requests).toStrictEqual([
          `/api/auth/sign-in/${kind}`,
          ...(emailEnabled ? ["/api/auth/two-factor/send-otp"] : []),
          verifyPath,
          verifyPath,
          freshSessionPath
        ])
        expect(
          await page.evaluate(() => ({
            storage: Object.entries(sessionStorage),
            local: Object.entries(localStorage),
            cookieVisible: document.cookie.includes("fixture-challenge")
          }))
        ).toStrictEqual({ storage: [], local: [], cookieVisible: false })
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  25_000
)

test.each(["sign-in", "auth", "auth-with-sign-up"])(
  "the public %s API accepts the original event map and does not report a challenge as signed in",
  async (component) => {
    const app = await loopback(false)
    try {
      const executablePath =
        process.env["CHROMIUM_PATH"] ??
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(4000)
        const errors: string[] = []
        const requests: string[] = []
        const user = { id: "fixture-user" }
        let requireChallenge = true
        page.on("pageerror", (error) => errors.push(error.name))
        await page.route("**/api/auth/**", async (route) => {
          const { pathname } = new URL(route.request().url())
          requests.push(pathname)
          if (pathname === "/api/auth/get-session") {
            await route.fulfill({
              json: { user, session: { userId: user.id } }
            })
          } else if (requireChallenge) {
            await route.fulfill({
              json: { twoFactorRedirect: true, twoFactorMethods: ["totp"] }
            })
          } else {
            await route.fulfill({ json: { user } })
          }
        })
        const pageUrl = new URL(publicContract, app.origin)
        pageUrl.searchParams.set("component", component)
        await page.goto(pageUrl.href)
        await page
          .getByLabel("Email", { exact: true })
          .fill("fixture@example.test")
        await page
          .getByLabel("Password", { exact: true })
          .fill("disposable-fixture")
        const submit = page.getByRole("button", {
          name: "Sign In",
          exact: true
        })
        await submit.click()
        await page.getByRole("alert").waitFor()
        expect(await submit.isEnabled()).toBe(true)
        expect(page.url()).toBe(pageUrl.href)
        expect(errors).toStrictEqual([])
        const reportedSignIn = () =>
          page
            .locator("#app")
            .evaluate((root) =>
              root instanceof HTMLElement ? root.dataset["signedIn"] : undefined
            )
        expect(await reportedSignIn()).toBeUndefined()
        expect(requests).toStrictEqual(["/api/auth/sign-in/email"])

        requireChallenge = false
        await page
          .getByLabel("Password", { exact: true })
          .fill("disposable-fixture")
        await submit.click()
        await expect.poll(reportedSignIn).toBe("true")
        expect(errors).toStrictEqual([])
        expect(requests).toStrictEqual([
          "/api/auth/sign-in/email",
          "/api/auth/sign-in/email",
          "/api/auth/get-session"
        ])
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  15_000
)
