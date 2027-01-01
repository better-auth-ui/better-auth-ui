import { passkey } from "@better-auth/passkey"

export const fixturePasskeysPath = "/api/auth/passkey"

const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u
export const isFixturePasskeyOrigin = (origin: string) =>
  /^http:\/\/localhost:\d+$/u.test(origin)

export function fixturePasskeyPlugin(
  authOrigin: string
): ReturnType<typeof passkey> {
  if (!isFixturePasskeyOrigin(authOrigin))
    throw new Error("Passkeys require the localhost Security fixture.")
  return passkey({
    rpID: "localhost",
    rpName: "EffectCN Example",
    origin: authOrigin,
    registration: { requireSession: true }
  })
}

const routes = {
  "/generate-authenticate-options": "GET",
  "/verify-authentication": "POST",
  "/generate-register-options": "GET",
  "/verify-registration": "POST",
  "/list-user-passkeys": "GET",
  "/update-passkey": "POST",
  "/delete-passkey": "POST"
} as const

function isRoute(path: string): path is keyof typeof routes {
  return Object.hasOwn(routes, path)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function row(data: unknown) {
  if (!isRecord(data)) throw new TypeError("Unconfirmed passkey.")
  const { id, name, createdAt } = data
  if (
    typeof id !== "string" ||
    typeof createdAt !== "string" ||
    !Number.isFinite(Date.parse(createdAt))
  ) {
    throw new TypeError("Unconfirmed passkey.")
  }
  return { id, name: typeof name === "string" ? name : null, createdAt }
}

function sessionIdentity(data: unknown) {
  if (!isRecord(data)) throw new TypeError("Unconfirmed passkey session.")
  const { session, user } = data
  if (isRecord(session) && isRecord(user)) {
    const { id, userId } = session
    if (
      typeof id === "string" &&
      id.length > 0 &&
      typeof userId === "string" &&
      userId.length > 0 &&
      userId === user["id"]
    ) {
      return { session: { id, userId }, user: { id: userId } }
    }
  }
  throw new TypeError("Unconfirmed passkey session.")
}

function json(body: unknown, status = 200, headers = new Headers()) {
  headers.set("Cache-Control", "no-store")
  headers.set("Referrer-Policy", "no-referrer")
  headers.set("X-Content-Type-Options", "nosniff")
  return Response.json(body, { status, headers })
}

function providerFailure(status: number) {
  switch (status) {
    case 400: {
      return json({ code: "BAD_REQUEST" }, 400)
    }
    case 401: {
      return json({ code: "UNAUTHORIZED" }, 401)
    }
    case 403: {
      return json({ code: "FORBIDDEN" }, 403)
    }
    case 404: {
      return json({ code: "NOT_FOUND" }, 404)
    }
    default: {
      return json({ code: "UNAVAILABLE" }, 503)
    }
  }
}

async function readFixtureJson(request: Request): Promise<unknown> {
  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    !request.body
  )
    return null
  const reader = request.body.getReader()
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  deadline.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(64 * 1024)
  let length = 0
  try {
    while (true) {
      const part = await reader.read()
      if (deadline.aborted) break
      if (part.done)
        return JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, length)
          )
        )
      if (length + part.value.length > bytes.length) break
      bytes.set(part.value, length)
      length += part.value.length
    }
  } catch {
    return null
  } finally {
    deadline.removeEventListener("abort", cancel)
    cancel()
  }
  return null
}

type Dispatch = {
  readonly requestOrigin: string
  readonly authOrigin: string
  readonly target: string | undefined
  readonly dispatch: (request: Request) => Promise<Response>
}

export async function handleFixturePasskeys(
  request: Request,
  { requestOrigin, authOrigin, target, dispatch }: Dispatch
) {
  const url = new URL(request.url)
  const path = url.pathname.slice(fixturePasskeysPath.length)
  if (
    !isFixturePasskeyOrigin(authOrigin) ||
    !loopback.test(requestOrigin) ||
    !isRoute(path) ||
    url.pathname !== `${fixturePasskeysPath}${path}` ||
    url.href !== `${url.origin}${target}` ||
    request.method !== routes[path] ||
    (path !== "/generate-register-options" && url.search)
  )
    return providerFailure(404)

  const origin = request.headers.get("Origin")
  const site = request.headers.get("Sec-Fetch-Site")
  if (
    (url.origin !== requestOrigin && url.origin !== authOrigin) ||
    (origin !== null && origin !== authOrigin) ||
    (request.method === "POST" && origin !== authOrigin) ||
    site === "same-site" ||
    site === "cross-site"
  )
    return providerFailure(403)

  const cookie = request.headers.get("Cookie")
  if (!cookie && path !== "/generate-authenticate-options")
    return providerFailure(401)
  const headers = new Headers()
  if (cookie) headers.set("Cookie", cookie)
  if (origin) headers.set("Origin", origin)
  if (site) headers.set("Sec-Fetch-Site", site)

  try {
    let body: string | undefined
    if (path === "/generate-register-options") {
      if (
        url.searchParams.getAll("name").length > 1 ||
        [...url.searchParams.keys()].some((key) => key !== "name")
      )
        return providerFailure(400)
    } else if (request.method === "POST") {
      const input = await readFixtureJson(request)
      if (!isRecord(input)) return providerFailure(400)
      if (
        path === "/verify-registration" &&
        Object.keys(input).some((key) => key !== "name" && key !== "response")
      )
        return providerFailure(400)
      body = JSON.stringify(input)
      headers.set("Content-Type", "application/json")
    }

    const response = await dispatch(
      new Request(url, { method: request.method, headers, body: body ?? null })
    )
    const data: unknown = await response.json()
    if (!response.ok) {
      if (
        response.status === 403 &&
        isRecord(data) &&
        data["code"] === "SESSION_NOT_FRESH"
      ) {
        return json({ code: "SESSION_NOT_FRESH" }, 403)
      }
      return providerFailure(response.status)
    }

    switch (path) {
      case "/generate-authenticate-options":
      case "/generate-register-options":
      case "/verify-authentication": {
        // Better Auth owns both the challenge and session cookies.
        const providerHeaders = new Headers()
        for (const responseCookie of response.headers.getSetCookie())
          providerHeaders.append("Set-Cookie", responseCookie)
        return json(
          path === "/verify-authentication" ? sessionIdentity(data) : data,
          200,
          providerHeaders
        )
      }
      case "/verify-registration": {
        return json(row(data))
      }
      case "/list-user-passkeys": {
        return Array.isArray(data)
          ? json(data.map((value) => row(value)))
          : providerFailure(503)
      }
      case "/update-passkey": {
        return isRecord(data)
          ? json({ passkey: row(data["passkey"]) })
          : providerFailure(503)
      }
      case "/delete-passkey": {
        return isRecord(data) && data["status"] === true
          ? json({ status: true })
          : providerFailure(503)
      }
      default: {
        return providerFailure(503)
      }
    }
  } catch {
    return providerFailure(503)
  }
}
