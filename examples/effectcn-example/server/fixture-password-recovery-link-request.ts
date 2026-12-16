import {
  isSignedOutRecoveryRequest,
  readRecoveryBody
} from "./fixture-password-recovery.ts"

export const linkRecoveryProviderPath = "/request-password-reset"
export const linkRecoveryRequestPath = `/api/auth${linkRecoveryProviderPath}`
export const linkRecoveryResetPath = "/auth/reset-password"
const privateHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
}

type LinkRequestOptions = {
  readonly origin: string
  readonly authCookiePrefix: string
  readonly dispatch: (request: globalThis.Request) => Promise<Response>
}

type TargetedRequestOptions = LinkRequestOptions & {
  readonly requestTarget: string | undefined
}

const failure = (status: number) =>
  Response.json(
    { error: "Password recovery not confirmed" },
    { status, headers: privateHeaders }
  )

function parseEmail(text: string) {
  const data: unknown = JSON.parse(text)
  if (
    typeof data !== "object" ||
    data === null ||
    globalThis.Array.isArray(data) ||
    Object.keys(data).length !== 2 ||
    !("email" in data) ||
    typeof data.email !== "string" ||
    !("redirectTo" in data) ||
    data.redirectTo !== linkRecoveryResetPath
  ) {
    return undefined
  }

  const email = data.email.trim().toLowerCase()
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(email)
    ? email
    : undefined
}

function isConfirmed(data: unknown) {
  return (
    typeof data === "object" &&
    data !== null &&
    !globalThis.Array.isArray(data) &&
    "status" in data &&
    data.status === true &&
    !("action" in data) &&
    !("redirect" in data) &&
    !("url" in data) &&
    !("error" in data)
  )
}

/** The original adapter target must precede URL normalization. */
export function handleFixturePasswordRecoveryLinkRequest(
  request: globalThis.Request,
  options: TargetedRequestOptions
): Promise<Response>
export function handleFixturePasswordRecoveryLinkRequest(
  request: globalThis.Request,
  requestTarget: string | undefined,
  options: LinkRequestOptions
): Promise<Response>
export async function handleFixturePasswordRecoveryLinkRequest(
  request: globalThis.Request,
  ...args:
    | [options: TargetedRequestOptions]
    | [requestTarget: string | undefined, options: LinkRequestOptions]
) {
  const options = args.length === 1 ? args[0] : args[1]
  const requestTarget = args.length === 1 ? args[0].requestTarget : args[0]
  const { origin, authCookiePrefix, dispatch } = options
  const url = new globalThis.URL(request.url)
  if (
    request.method !== "POST" ||
    requestTarget !== linkRecoveryRequestPath ||
    url.href !== `${url.origin}${linkRecoveryRequestPath}`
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

  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  ) {
    return failure(400)
  }

  const body = await readRecoveryBody(request)
  if ("status" in body) {
    return failure(body.status)
  }

  let email: string | undefined
  try {
    email = parseEmail(body.text)
  } catch {
    return failure(400)
  }
  if (!email) {
    return failure(400)
  }

  try {
    const outgoing = new globalThis.Request(
      `${origin}${linkRecoveryRequestPath}`,
      {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ email, redirectTo: linkRecoveryResetPath }),
        redirect: "error",
        signal: request.signal
      }
    )
    const reply = await dispatch(outgoing)

    if (reply.status === 429) {
      return failure(429)
    }
    if (reply.status >= 400 && reply.status < 500) {
      return failure(400)
    }
    if (
      reply.status !== 200 ||
      reply.redirected ||
      reply.type === "opaqueredirect" ||
      reply.headers.has("Location") ||
      reply.headers.has("Set-Cookie")
    ) {
      return failure(500)
    }

    const replyBody = await readRecoveryBody(reply)
    if ("status" in replyBody || !isConfirmed(JSON.parse(replyBody.text))) {
      return failure(500)
    }

    return Response.json({ status: true }, { headers: privateHeaders })
  } catch {
    return failure(500)
  }
}
