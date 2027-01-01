// Runs a real Better Auth server for browser tests. Register `authCommands`
// as Vitest browser commands. They run in the Vitest Node process, so the
// server keeps the cookies the way a browser would. A Response built in page
// JavaScript drops Set-Cookie.
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { emailOTP } from "better-auth/plugins"
import type { BrowserCommand } from "vitest/node"
import {
  AUTH_ORIGIN,
  type AuthRequest,
  type AuthResponse,
  type MailKind,
  type SentMail,
  type TestUser
} from "./protocol"

function createTestAuth(outbox: SentMail[]) {
  return betterAuth({
    baseURL: AUTH_ORIGIN,
    secret: "real-auth-browser-test-secret-with-32-plus-characters",
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: []
    }),
    emailAndPassword: {
      enabled: true,
      sendResetPassword: ({ user, token }) => {
        outbox.push({ to: user.email, kind: "reset-password", value: token })
        return Promise.resolve()
      }
    },
    plugins: [
      emailOTP({
        sendVerificationOTP: ({ email, otp, type }) => {
          outbox.push({ to: email, kind: type, value: otp })
          return Promise.resolve()
        }
      })
    ]
  })
}

type Backend = {
  auth: ReturnType<typeof createTestAuth>
  cookies: Map<string, string>
  outbox: SentMail[]
}

// One server per test file, so parallel files do not share users or cookies.
const backends = new Map<string, Backend>()

function backendFor(testPath = "") {
  let backend = backends.get(testPath)
  if (!backend) {
    const outbox: SentMail[] = []
    backend = { auth: createTestAuth(outbox), cookies: new Map(), outbox }
    backends.set(testPath, backend)
  }
  return backend
}

function cookieHeader(cookies: Map<string, string>) {
  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ")
}

function storeCookies(cookies: Map<string, string>, response: Response) {
  for (const setCookie of response.headers.getSetCookie()) {
    const [pair = "", ...attributes] = setCookie.split(";")
    const separator = pair.indexOf("=")
    const name = pair.slice(0, separator).trim()
    const value = pair.slice(separator + 1).trim()
    const expired = attributes.some((attribute) =>
      /^\s*max-age=0\s*$/iu.test(attribute)
    )
    if (expired || value === "") cookies.delete(name)
    else cookies.set(name, value)
  }
}

const authFetch: BrowserCommand<[request: AuthRequest]> = async (
  { testPath },
  request
) => {
  const url = new URL(request.url)
  // Browser input reaches the Node process here, so accept only auth routes.
  if (url.origin !== AUTH_ORIGIN || !url.pathname.startsWith("/api/auth/")) {
    throw new Error(`authFetch only serves ${AUTH_ORIGIN}/api/auth/*`)
  }

  const { auth, cookies } = backendFor(testPath)
  const headers = new Headers(request.headers)
  headers.set("origin", AUTH_ORIGIN)
  if (cookies.size > 0) headers.set("cookie", cookieHeader(cookies))

  const response = await auth.handler(
    new Request(url, { method: request.method, headers, body: request.body })
  )
  storeCookies(cookies, response)

  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers].filter(([name]) => name !== "set-cookie"),
    body: await response.text()
  } satisfies AuthResponse
}

const resetAuth: BrowserCommand = ({ testPath }) => {
  backends.delete(testPath ?? "")
}

/** Creates a user with a password, without signing in. */
const seedUser: BrowserCommand<[user: TestUser]> = async (
  { testPath },
  user
) => {
  await backendFor(testPath).auth.api.signUpEmail({ body: user })
}

/** Signs a user in without the UI, the way a returning visitor would be. */
const signInAs: BrowserCommand<[user: TestUser]> = async (
  { testPath },
  user
) => {
  const { auth, cookies } = backendFor(testPath)
  const response = await auth.api.signInEmail({
    body: { email: user.email, password: user.password },
    asResponse: true
  })
  storeCookies(cookies, response)
}

/** Returns the email of the signed-in user, or null. */
const sessionEmail: BrowserCommand = async ({ testPath }) => {
  const { auth, cookies } = backendFor(testPath)
  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cookieHeader(cookies) })
  })
  return session?.user.email ?? null
}

/** Returns the newest code or token emailed to an address, or null. */
const lastMail: BrowserCommand<[to: string, kind: MailKind]> = (
  { testPath },
  to,
  kind
) => {
  const sent = backendFor(testPath).outbox.filter(
    (mail) => mail.to === to && mail.kind === kind
  )
  return sent.at(-1)?.value ?? null
}

/** Checks a password on the server without changing the browser session. */
const passwordWorks: BrowserCommand<[user: TestUser]> = async (
  { testPath },
  user
) => {
  const response = await backendFor(testPath).auth.api.signInEmail({
    body: { email: user.email, password: user.password },
    asResponse: true
  })
  return response.ok
}

export const authCommands = {
  authFetch,
  resetAuth,
  seedUser,
  signInAs,
  sessionEmail,
  lastMail,
  passwordWorks
}
