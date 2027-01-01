import { Array, Option, Schema } from "effect"
import { deleteAccountPath } from "../src/components/auth/security-delete-account/contract.ts"
import { readRecoveryBody } from "./fixture-password-recovery.ts"

const id = Schema.String.check(Schema.isMinLength(1))
const currentSession = Schema.decodeUnknownOption(
  Schema.Struct({
    user: Schema.Struct({ id }),
    session: Schema.Struct({ userId: id })
  })
)
const accounts = Schema.decodeUnknownOption(
  Schema.Array(Schema.Struct({ userId: id, providerId: id }))
)
const decodeBody = Schema.decodeUnknownOption(
  Schema.Struct({
    password: Schema.optionalKey(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
    )
  }),
  { onExcessProperty: "error" }
)
const expired = Schema.is(
  Schema.Struct({ code: Schema.Literal("SESSION_EXPIRED") })
)
const deleted = Schema.is(
  Schema.Struct({
    success: Schema.Literal(true),
    message: Schema.Literal("User deleted")
  })
)

function json(body: object, status = 200, cookies: readonly string[] = []) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  })
  for (const cookie of cookies) {
    headers.append("Set-Cookie", cookie)
  }
  return Response.json(body, { status, headers })
}

function denied(status: number) {
  return json({ confirmed: false }, status)
}

async function deletionBody(request: Request) {
  if (
    request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  ) {
    return Option.none()
  }
  const body = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in body)) {
    return Option.none()
  }
  try {
    return decodeBody(JSON.parse(body.text))
  } catch {
    return Option.none()
  }
}

export async function launcherDelete(
  request: Request,
  dispatch: (request: Request) => Promise<Response>
): Promise<Response | undefined> {
  const { origin, pathname } = new URL(request.url)
  // Native deletion is internal: a fresh credential session must still supply its password.
  if (
    pathname === "/api/auth/delete-user" ||
    pathname.startsWith("/api/auth/delete-user/")
  ) {
    return denied(404)
  }
  if (pathname !== deleteAccountPath) {
    return undefined
  }
  const read = request.method === "GET"
  if (
    (!read && request.method !== "POST") ||
    request.url !== origin + deleteAccountPath
  ) {
    return denied(404)
  }

  const source = request.headers.get("origin")
  const site = request.headers.get("sec-fetch-site")
  if (
    ((!read || source !== null) && source !== origin) ||
    site === "cross-site" ||
    site === "same-site"
  ) {
    return denied(403)
  }
  const cookie = request.headers.get("cookie")
  if (!cookie) {
    return denied(401)
  }

  const { signal } = request
  const get = (path: string) =>
    dispatch(
      new Request(`${origin}/api/auth/${path}`, { headers: { cookie }, signal })
    )
  try {
    const sessionReply = await get(
      "get-session?disableCookieCache=true&disableRefresh=true"
    )
    if (!sessionReply.ok) {
      return denied(sessionReply.status === 401 ? 401 : 503)
    }
    const current = currentSession(await sessionReply.json())
    if (
      Option.isNone(current) ||
      current.value.user.id !== current.value.session.userId
    ) {
      return denied(401)
    }

    const linked = await get("list-accounts")
    if (!linked.ok) {
      return denied(503)
    }
    const rows = accounts(await linked.json())
    if (
      Option.isNone(rows) ||
      Array.some(rows.value, (row) => row.userId !== current.value.user.id)
    ) {
      return denied(503)
    }
    const needsPassword = Array.some(
      rows.value,
      (row) => row.providerId === "credential"
    )
    if (read) {
      return json({ needsPassword })
    }

    const input = await deletionBody(request)
    if (
      Option.isNone(input) ||
      needsPassword !== (input.value.password !== undefined)
    ) {
      return denied(400)
    }
    if (signal.aborted) {
      return denied(409)
    }

    // Better Auth checks the password or, when absent, the configured session freshAge.
    const reply = await dispatch(
      new Request(`${origin}/api/auth/delete-user`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(input.value),
        signal
      })
    )
    const result: unknown = await reply.json()
    if (reply.status === 400 && expired(result)) {
      return json(
        { confirmed: false, reason: "reauthentication-required" },
        403
      )
    }
    if (reply.status === 400 || reply.status === 401 || reply.status === 403) {
      return denied(reply.status)
    }
    if (reply.status !== 200 || !deleted(result)) {
      return denied(503)
    }
    return json({ confirmed: true }, 200, reply.headers.getSetCookie())
  } catch {
    return denied(503)
  }
}
