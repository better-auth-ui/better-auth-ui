import { Array } from "effect"
import {
  isSignedOutRecoveryRequest,
  readRecoveryBody
} from "./fixture-password-recovery.ts"

const path = "/api/auth/reset-password"
export { path as linkRecoveryConfirmationPath }
const privateHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
}

type LinkConfirmationOptions = {
  readonly origin: string
  readonly authCookiePrefix: string
  readonly dispatch: (request: globalThis.Request) => Promise<Response>
}

type TargetedConfirmationOptions = LinkConfirmationOptions & {
  readonly requestTarget: string | undefined
}

const failure = (status: number) =>
  Response.json(
    { error: "Password recovery not confirmed" },
    { status, headers: privateHeaders }
  )

function discardReply(reply: Response, status: number) {
  // The rejected body belongs to the dispatcher; request cleanup without
  // delaying the fixed public response or surfacing the producer's error.
  void reply.body?.cancel().catch(() => undefined)
  return failure(status)
}

function isJson(headers: Headers) {
  return (
    headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() ===
    "application/json"
  )
}

function hasMemberCount(text: string, expected: number) {
  // The caller already validated a flat JSON object. Count its separators
  // outside strings so duplicate keys cannot disappear during JSON.parse.
  const tokens = text.match(/"(?:[^"\\]|\\[\s\S])*"|:/gu)
  return (
    tokens !== null &&
    Array.filter(tokens, (token) => token === ":").length === expected
  )
}

type Confirmation = { token: string; newPassword: string }

function parseConfirmation(text: string): Confirmation | undefined {
  const data: unknown = JSON.parse(text)
  if (
    typeof data !== "object" ||
    data === null ||
    globalThis.Array.isArray(data) ||
    Object.keys(data).length !== 2 ||
    !("token" in data) ||
    typeof data.token !== "string" ||
    !data.token.trim() ||
    !("newPassword" in data) ||
    typeof data.newPassword !== "string" ||
    !data.newPassword ||
    !hasMemberCount(text, 2)
  ) {
    return undefined
  }
  return { token: data.token, newPassword: data.newPassword }
}

function isConfirmed(text: string) {
  const data: unknown = JSON.parse(text)
  return (
    typeof data === "object" &&
    data !== null &&
    !globalThis.Array.isArray(data) &&
    Object.keys(data).length === 1 &&
    "status" in data &&
    data.status === true &&
    hasMemberCount(text, 1)
  )
}

/** Unmounted transport; the original adapter target must precede URL normalization. */
export function handleFixturePasswordRecoveryLinkConfirmation(
  request: globalThis.Request,
  options: TargetedConfirmationOptions
): Promise<Response>
export function handleFixturePasswordRecoveryLinkConfirmation(
  request: globalThis.Request,
  requestTarget: string | undefined,
  options: LinkConfirmationOptions
): Promise<Response>
export async function handleFixturePasswordRecoveryLinkConfirmation(
  request: globalThis.Request,
  ...args:
    | [options: TargetedConfirmationOptions]
    | [requestTarget: string | undefined, options: LinkConfirmationOptions]
) {
  const options = args.length === 1 ? args[0] : args[1]
  const requestTarget = args.length === 1 ? args[0].requestTarget : args[0]
  const { origin, authCookiePrefix, dispatch } = options
  const url = new globalThis.URL(request.url)
  if (
    request.method !== "POST" ||
    requestTarget !== path ||
    url.href !== `${url.origin}${path}`
  ) {
    return failure(404)
  }

  if (
    url.origin !== origin ||
    request.headers.get("Origin") !== origin ||
    request.headers.get("Sec-Fetch-Site") === "cross-site" ||
    !isSignedOutRecoveryRequest(request.headers, authCookiePrefix)
  ) {
    return failure(403)
  }

  if (!isJson(request.headers)) {
    return failure(400)
  }

  const body = await readRecoveryBody(request, { strictUtf8: true })
  if ("status" in body) {
    return failure(body.status)
  }

  let input: Confirmation | undefined
  try {
    input = parseConfirmation(body.text)
  } catch {
    return failure(400)
  }
  if (!input) {
    return failure(400)
  }

  try {
    const reply = await dispatch(
      new globalThis.Request(`${origin}${path}`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(input),
        redirect: "error",
        signal: request.signal
      })
    )

    if (reply.status === 429) {
      return discardReply(reply, 429)
    }
    if (reply.status >= 400 && reply.status < 500) {
      return discardReply(reply, 400)
    }
    if (
      reply.status !== 200 ||
      reply.redirected ||
      reply.type === "opaqueredirect" ||
      reply.headers.has("Location") ||
      reply.headers.has("Set-Cookie") ||
      !isJson(reply.headers)
    ) {
      return discardReply(reply, 500)
    }

    const result = await readRecoveryBody(reply, { strictUtf8: true })
    // An unconfirmed result after dispatch cannot establish lack of mutation.
    if ("status" in result || !isConfirmed(result.text)) {
      return failure(500)
    }

    return Response.json({ status: true }, { headers: privateHeaders })
  } catch {
    return failure(500)
  }
}
