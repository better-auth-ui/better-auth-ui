import { Array } from "effect"
import { expect, it, vi } from "vitest"
import {
  fixture,
  startExample,
  type StartExampleOptions
} from "../server/example"
import { fixturePasswordlessRecoveryEmail } from "../server/fixture-password-recovery"

const requestPath = "/api/auth/request-password-reset"
const confirmationPath = "/api/auth/reset-password"
const resetPage = "/auth/reset-password"
const otpPath = "/api/auth/email-otp/request-password-reset"
const ownershipPath = "/api/auth/send-verification-email"
const accepted = '{"status":true}'
const failure = '{"error":"Password recovery not confirmed"}'

async function withFixture(
  options: Omit<StartExampleOptions, "database" | "port">,
  exercise: (origin: string) => Promise<void>
) {
  const server = await startExample({
    database: "fixture",
    port: 0,
    ...options
  })
  try {
    await exercise(server.origin)
  } finally {
    await server.close()
  }
}

async function call(
  origin: string,
  {
    path,
    init
  }: {
    readonly path: string
    readonly init?: RequestInit
  }
) {
  try {
    return await fetch(`${origin}${path}`, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(4000)
    })
  } catch {
    throw new Error("Loopback fixture request failed")
  }
}

const json = (
  body: object,
  headers: globalThis.Record<string, string>
): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body)
})

function requestReset(
  origin: string,
  {
    email = fixture.email,
    headers,
    redirectTo = resetPage
  }: {
    readonly email?: string
    readonly headers?: globalThis.Record<string, string>
    readonly redirectTo?: string
  } = {}
) {
  return call(origin, {
    path: requestPath,
    init: json({ email, redirectTo }, headers ?? { Origin: origin })
  })
}

async function expectPublic(
  response: Response,
  {
    status,
    body,
    privateResponse = true
  }: {
    readonly status: number
    readonly body: string
    readonly privateResponse?: boolean
  }
) {
  expect(response.status).toBe(status)
  expect(response.headers.has("Location")).toBe(false)
  expect(response.headers.has("Set-Cookie")).toBe(false)
  const requiredHeaders = privateResponse
    ? { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
    : {}
  for (const [name, value] of Object.entries(requiredHeaders))
    expect(response.headers.get(name)).toBe(value)
  // Do not put an unexpected response body in assertion diagnostics.
  expect(Object.is(await response.text(), body)).toBe(true)
}

it("acknowledges eligible, missing and passwordless addresses identically but captures only the eligible request", async () => {
  let fixtureOrigin: string | undefined
  let captures = 0
  let metadataMatches = false
  await withFixture(
    {
      capturePasswordRecoveryLink(value) {
        const url = new URL(value)
        metadataMatches =
          url.origin === fixtureOrigin &&
          url.searchParams.get("callbackURL") === resetPage
        captures++
      }
    },
    async (origin) => {
      fixtureOrigin = origin
      expect(captures).toBe(0)
      await expectPublic(
        await requestReset(origin, { email: "missing-recovery@example.test" }),
        { status: 200, body: accepted }
      )
      await expectPublic(
        await requestReset(origin, { email: fixturePasswordlessRecoveryEmail }),
        { status: 200, body: accepted }
      )
      expect(captures).toBe(0)
      await expectPublic(await requestReset(origin), {
        status: 200,
        body: accepted
      })
      expect(captures).toBe(1)
      expect(metadataMatches).toBe(true)
    }
  )
})

it("leaves the request closed by default and when publicOrigin is set", async () => {
  await withFixture({}, async (origin) => {
    await expectPublic(await requestReset(origin), {
      status: 404,
      body: "",
      privateResponse: false
    })
  })
  let captures = 0
  await withFixture(
    {
      publicOrigin: "http://127.0.0.1:3100",
      capturePasswordRecoveryLink: () => {
        captures++
      }
    },
    async (origin) => {
      await expectPublic(await requestReset(origin), {
        status: 404,
        body: "",
        privateResponse: false
      })
      expect(captures).toBe(0)
    }
  )
})

const emptyConfirmation = (origin: string) =>
  call(origin, { path: confirmationPath, init: json({}, { Origin: origin }) })

it("requires an independent direct-fixture opt-in for link confirmation", async () => {
  await withFixture({}, async (origin) => {
    await expectPublic(await emptyConfirmation(origin), {
      status: 404,
      body: "",
      privateResponse: false
    })
  })
  let siblingCaptures = 0
  await withFixture(
    {
      capturePasswordRecoveryOtp: () => {
        siblingCaptures++
      }
    },
    async (origin) => {
      await expectPublic(await emptyConfirmation(origin), {
        status: 404,
        body: "",
        privateResponse: false
      })
      expect(siblingCaptures).toBe(0)
    }
  )
  await withFixture(
    {
      enablePasswordRecoveryLinkCompletion: true,
      publicOrigin: "http://127.0.0.1:3100"
    },
    async (origin) => {
      await expectPublic(await emptyConfirmation(origin), {
        status: 404,
        body: "",
        privateResponse: false
      })
    }
  )
  await withFixture(
    { enablePasswordRecoveryLinkCompletion: true },
    async (origin) => {
      await expectPublic(await emptyConfirmation(origin), {
        status: 400,
        body: failure
      })
      await expectPublic(await requestReset(origin), {
        status: 404,
        body: "",
        privateResponse: false
      })
      await expectPublic(await call(origin, { path: confirmationPath }), {
        status: 404,
        body: "",
        privateResponse: false
      })
      await expectPublic(await call(origin, { path: resetPage }), {
        status: 404,
        body: "",
        privateResponse: false
      })
    }
  )
})

it("confirms an eligible reset over direct SQLite without signing in", async () => {
  if (
    Array.some(
      ["DEBUG", "DEBUG_FILE", "NODE_DEBUG", "NODE_DEBUG_NATIVE", "PWDEBUG"],
      (name) => globalThis.Boolean(process.env[name])
    )
  ) {
    throw new Error("Disable diagnostic output for the private fixture")
  }

  const handoff: { captureCount: number; value?: string } = { captureCount: 0 }
  const unrelatedEmail = "unrelated-recovery@example.test"
  const newPassword = "synthetic-replacement-password"
  try {
    await withFixture(
      {
        enablePasswordRecoveryLinkCompletion: true,
        capturePasswordRecoveryLink(value) {
          handoff.captureCount++
          handoff.value = value
        }
      },
      async (origin) => {
        const post = (
          path: string,
          {
            body,
            headers = {}
          }: {
            readonly body: object
            readonly headers?: globalThis.Record<string, string>
          }
        ) =>
          call(origin, {
            path,
            init: json(body, { Origin: origin, ...headers })
          })
        const signIn = ({
          email,
          password
        }: {
          readonly email: string
          readonly password: string
        }) => post("/api/auth/sign-in/email", { body: { email, password } })
        const cookieFor = async (email: string) => {
          const reply = await signIn({ email, password: fixture.password })
          expect(reply.status).toBe(200)
          const cookie = Array.map(
            reply.headers.getSetCookie(),
            (value) => value.split(";", 1)[0]
          ).join("; ")
          if (!cookie) throw new Error("Missing synthetic sign-in cookie")
          return cookie
        }
        const session = (cookie: string) =>
          call(origin, {
            path: "/api/auth/get-session?disableCookieCache=true&disableRefresh=true",
            init: { headers: { Cookie: cookie } }
          })
        const before = async ({
          cookie,
          email
        }: {
          readonly cookie: string
          readonly email: string
        }) => {
          const reply = await session(cookie)
          expect(reply.status).toBe(200)
          const result: unknown = await reply.json().catch(() => null)
          return (
            typeof result === "object" &&
            result !== null &&
            "user" in result &&
            typeof result.user === "object" &&
            result.user !== null &&
            "email" in result.user &&
            result.user.email === email
          )
        }
        const registered = await post("/api/auth/sign-up/email", {
          body: {
            name: "Unrelated fixture",
            email: unrelatedEmail,
            username: "unrelated.fixture",
            password: fixture.password
          }
        })
        expect(registered.status).toBe(200)
        const first = await cookieFor(fixture.email)
        const second = await cookieFor(fixture.email)
        const unrelated = await cookieFor(unrelatedEmail)
        expect(Object.is(first, second)).toBe(false)
        expect(await before({ cookie: first, email: fixture.email })).toBe(true)
        expect(await before({ cookie: second, email: fixture.email })).toBe(
          true
        )
        expect(await before({ cookie: unrelated, email: unrelatedEmail })).toBe(
          true
        )
        await expectPublic(
          await post(confirmationPath, {
            body: {},
            headers: { Cookie: first }
          }),
          { status: 403, body: failure }
        )
        await expectPublic(await requestReset(origin), {
          status: 200,
          body: accepted
        })
        expect(handoff.captureCount).toBe(1)
        const value = handoff.value
        delete handoff.value
        if (!value) throw new Error("Missing private fixture delivery")
        let token: string | undefined
        try {
          const delivery = new URL(value)
          if (
            delivery.origin === origin &&
            delivery.pathname.startsWith(`${confirmationPath}/`)
          )
            token = delivery.pathname.split("/").at(-1)
        } catch {
          throw new Error("Invalid private fixture delivery")
        }
        if (!token) throw new Error("Missing private confirmation input")
        const reply = await post(confirmationPath, {
          body: { token, newPassword }
        })
        await expectPublic(reply, { status: 200, body: accepted })
        for (const cookie of [first, second]) {
          const result = await session(cookie)
          expect(result.status).toBe(200)
          expect(Object.is(await result.text(), "null")).toBe(true)
        }
        expect(await before({ cookie: unrelated, email: unrelatedEmail })).toBe(
          true
        )
        expect(
          (await signIn({ email: unrelatedEmail, password: fixture.password }))
            .status
        ).toBe(200)
        const updated = await signIn({
          email: fixture.email,
          password: newPassword
        })
        expect(updated.status).toBe(200)
        const result: unknown = await updated.json().catch(() => null)
        expect(
          typeof result === "object" &&
            result !== null &&
            "user" in result &&
            typeof result.user === "object" &&
            result.user !== null &&
            "emailVerified" in result.user &&
            result.user.emailVerified === false
        ).toBe(true)
      }
    )
  } finally {
    delete handoff.value
  }
})

it("declines ordinary invalid admission and keeps the landing and completion routes closed", async () => {
  let captures = 0
  await withFixture(
    {
      capturePasswordRecoveryLink: () => {
        captures++
      }
    },
    async (origin) => {
      for (const headers of [
        {},
        { Origin: "http://127.0.0.1:1" },
        { Origin: origin, "Sec-Fetch-Site": "cross-site" },
        { Origin: origin, Authorization: "Bearer synthetic" },
        {
          Origin: origin,
          Cookie: "better-auth-effect-example.session_token=synthetic"
        }
      ] satisfies globalThis.Record<string, string>[]) {
        await expectPublic(
          await requestReset(origin, { email: fixture.email, headers }),
          { status: 403, body: failure }
        )
      }
      await expectPublic(
        await requestReset(origin, {
          email: fixture.email,
          headers: { Origin: origin },
          redirectTo: "/auth/sign-in"
        }),
        { status: 400, body: failure }
      )
      await expectPublic(
        await call(origin, {
          path: `${requestPath}?source=fixture`,
          init: json(
            { email: fixture.email, redirectTo: resetPage },
            { Origin: origin }
          )
        }),
        { status: 404, body: failure }
      )
      await expectPublic(await call(origin, { path: requestPath }), {
        status: 404,
        body: "",
        privateResponse: false
      })
      await expectPublic(await call(origin, { path: resetPage }), {
        status: 404,
        body: "",
        privateResponse: false
      })
      await expectPublic(
        await call(origin, {
          path: otpPath,
          init: json({ email: fixture.email }, { Origin: origin })
        }),
        { status: 404, body: "", privateResponse: false }
      )
      await expectPublic(
        await call(origin, { path: "/api/auth/reset-password/never-issued" }),
        { status: 404, body: "", privateResponse: false }
      )
      await expectPublic(
        await call(origin, {
          path: "/api/auth/reset-password",
          init: { method: "POST" }
        }),
        { status: 404, body: "", privateResponse: false }
      )
      expect(captures).toBe(0)
    }
  )
})

it("acknowledges a validated private capture rejection without retry or diagnostics", async () => {
  let captures = 0
  await withFixture(
    {
      capturePasswordRecoveryLink: () => {
        captures++
        return Promise.reject(new Error("Synthetic capture failed"))
      }
    },
    async (origin) => {
      let diagnostics = 0
      const suppress = () => {
        diagnostics++
      }
      const error = vi.spyOn(console, "error").mockImplementation(suppress)
      const warn = vi.spyOn(console, "warn").mockImplementation(suppress)
      try {
        await expectPublic(
          await requestReset(origin, {
            email: "missing-recovery@example.test"
          }),
          { status: 200, body: accepted }
        )
        expect(captures).toBe(0)
        await expectPublic(
          await requestReset(origin, {
            email: fixturePasswordlessRecoveryEmail
          }),
          { status: 200, body: accepted }
        )
        expect(captures).toBe(0)
        await expectPublic(await requestReset(origin), {
          status: 200,
          body: accepted
        })
      } finally {
        error.mockRestore()
        warn.mockRestore()
      }
      expect(captures).toBe(1)
      expect(diagnostics).toBe(0)
    }
  )
})

it("keeps OTP recovery and signed-in ownership requests independent with link recovery enabled", async () => {
  const captures = { link: 0, otp: 0, ownership: 0 }
  await withFixture(
    {
      capturePasswordRecoveryLink: () => {
        captures.link++
      },
      capturePasswordRecoveryOtp: () => {
        captures.otp++
      },
      captureVerificationLink: () => {
        captures.ownership++
      }
    },
    async (origin) => {
      const headers = { Origin: origin }
      await expectPublic(await requestReset(origin), {
        status: 200,
        body: accepted
      })
      expect(captures).toStrictEqual({ link: 1, otp: 0, ownership: 0 })
      await expectPublic(
        await call(origin, {
          path: otpPath,
          init: json({ email: fixture.email }, headers)
        }),
        { status: 200, body: '{"success":true}' }
      )
      expect(captures).toStrictEqual({ link: 1, otp: 1, ownership: 0 })
      const login = await call(origin, {
        path: "/api/auth/sign-in/email",
        init: json(
          { email: fixture.email, password: fixture.password },
          headers
        )
      })
      expect(login.status).toBe(200)
      const cookie = Array.map(
        login.headers.getSetCookie(),
        (entry) => entry.split(";", 1)[0]
      ).join("; ")
      expect(globalThis.Boolean(cookie)).toBe(true)
      await login.body?.cancel()
      await expectPublic(
        await call(origin, {
          path: ownershipPath,
          init: json({ email: fixture.email }, { ...headers, Cookie: cookie })
        }),
        { status: 200, body: accepted }
      )
      expect(captures).toStrictEqual({ link: 1, otp: 1, ownership: 1 })
    }
  )
})
